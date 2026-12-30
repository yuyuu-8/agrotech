"""Адаптер проверяется на ответах, записанных с настоящего сервиса (dosing/fixtures)."""
import json
from pathlib import Path
from unittest import mock

import httpx
from django.test import TestCase, override_settings

from . import client
from .models import NitrogenRun
from .views import refresh

FIXTURES = Path(__file__).parent / "fixtures"
recorded = lambda name: json.loads((FIXTURES / f"{name}.json").read_text())
API = "/api/v1/nitrogen"
REAL_CLIENT = httpx.Client
BARLEY = dict(crop="spring_barley")


class Service:
    """Заменяет сеть: {"GET /v1/meta": ответ | (код, ответ) | исключение}; остальное считается ошибкой теста."""

    def __init__(self, answers: dict):
        self.answers, self.requests = answers, []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        name = f"{request.method} {request.url.path}"
        self.requests.append((name, json.loads(request.content) if request.content else None))
        answer = self.answers[name]
        if isinstance(answer, Exception):
            raise answer
        if callable(answer):
            answer = answer(request)
        status, body = answer if isinstance(answer, tuple) else (200, answer)
        return httpx.Response(status, content=body) if isinstance(body, bytes) else httpx.Response(status, json=body)


@override_settings(PARETO_API_URL="http://pareto.test")
class DosingTest(TestCase):
    def service(self, **changes) -> Service:
        advice, season = recorded("advice"), recorded("season")
        service = Service({
            "GET /v1/meta": recorded("meta"), "GET /v1/fields/reference": recorded("field"),
            "POST /v1/advice": (202, dict(id=advice["id"])), f"GET /v1/runs/{advice['id']}": advice,
            "POST /v1/seasons": (202, dict(id=season["id"])), f"GET /v1/runs/{season['id']}": season,
        } | changes)
        patch = mock.patch.object(client.httpx, "Client", lambda **options: REAL_CLIENT(transport=httpx.MockTransport(service), **options))
        patch.start()
        self.addCleanup(patch.stop)
        return service

    def post(self, path, **body):
        return self.client.post(f"{API}/{path}/", body, content_type="application/json")

    def assert_refused(self, response, status, code):
        self.assertEqual((response.status_code, response.json()["detail"]["code"]), (status, code))
        self.assertTrue(response.json()["detail"]["message"])

    def test_advice_is_stored_and_not_doubled(self):
        service = self.service()
        first, second = self.post("advice", **BARLEY), self.post("advice", **BARLEY)
        self.assertEqual(first.status_code, 202)
        self.assertEqual(first.json()["id"], second.json()["id"])
        self.assertEqual(first.json()["result"], recorded("advice")["result"])
        self.assertEqual(first.json()["place"]["id"], "reference")
        self.assertEqual(NitrogenRun.objects.count(), 1)
        self.assertIn(("POST /v1/advice", dict(field_id="reference")), service.requests)

    def test_season_passes_the_year_and_the_doses(self):
        service = self.service()
        response = self.post("seasons", **BARLEY, year=2017)
        self.assertEqual(response.json()["result"]["steps"], recorded("season")["result"]["steps"])
        self.assertIn(("POST /v1/seasons", dict(field_id="reference", year=2017, x1=60.0, x2=10.0, theta="main")), service.requests)

    def test_finished_run_is_read_without_the_service(self):
        self.service()
        run = self.post("advice", **BARLEY).json()["id"]
        self.service(**{f"GET /v1/runs/{recorded('advice')['id']}": httpx.ConnectError("down")})
        self.assertEqual(self.client.get(f"{API}/runs/{run}/").json()["status"], "done")
        self.assertEqual([r["id"] for r in self.client.get(f"{API}/runs/").json()], [run])

    @override_settings(STATELESS=True)
    def test_another_copy_of_the_public_site_knows_the_same_run(self):
        season = recorded("season")
        self.service()
        run = self.post("seasons", **BARLEY, year=2017).json()
        NitrogenRun.objects.all().delete()      # запрос пришёл в копию сервера с пустой базой
        again = self.client.get(f"{API}/runs/{run['id']}/").json()
        self.assertEqual({k: again[k] for k in ("id", "kind", "place", "result")}, {k: run[k] for k in ("id", "kind", "place", "result")})
        self.assertEqual(again["request"]["year"], season["params"]["year"])
        self.assertEqual(self.client.get(f"{API}/runs/").json(), [])

    def test_unfinished_run_goes_on_and_can_be_stopped(self):
        advice = recorded("advice")
        running = advice | dict(status="running", result=None, progress=dict(evaluated=16, total=2700))
        name = f"/v1/runs/{advice['id']}"
        service = self.service(**{f"GET {name}": running, f"DELETE {name}": (202, dict(id=advice["id"]))})
        run = self.post("advice", **BARLEY).json()
        self.assertEqual((run["status"], run["progress"]["evaluated"]), ("running", 16))
        service.answers[f"GET {name}"] = running | dict(status="cancelled")
        self.assertEqual(self.client.delete(f"{API}/runs/{run['id']}/").json()["status"], "cancelled")
        self.assertIn((f"DELETE {name}", None), service.requests)

    def test_run_the_service_has_lost(self):
        advice = recorded("advice")
        name = f"GET /v1/runs/{advice['id']}"
        service = self.service(**{name: advice | dict(status="running", result=None)})
        run = self.post("advice", **BARLEY).json()["id"]
        service.answers[name] = (404, dict(detail=dict(code="RUN_NOT_FOUND", message="Расчёт не найден")))
        self.assertEqual(self.client.get(f"{API}/runs/{run}/").json()["status"], "lost")

    def test_history_survives_a_service_that_is_down(self):
        advice = recorded("advice")
        name = f"GET /v1/runs/{advice['id']}"
        service = self.service(**{name: advice | dict(status="running", result=None)})
        self.post("advice", **BARLEY)
        service.answers[name] = httpx.ConnectError("down")
        self.assertEqual([r["status"] for r in self.client.get(f"{API}/runs/").json()], ["running"])

    def test_older_state_does_not_replace_the_result(self):
        """Медленный ответ «считается» приходит после того, как другой запрос записал готовый результат."""
        advice = recorded("advice")
        name = f"GET /v1/runs/{advice['id']}"
        running = advice | dict(status="running", result=None)
        service = self.service(**{name: running})
        run = NitrogenRun.objects.get(pk=self.post("advice", **BARLEY).json()["id"])

        def slow(request):
            NitrogenRun.objects.filter(pk=run.pk).update(status="done", result=advice["result"])
            return running
        service.answers[name] = slow
        self.assertEqual(refresh(run).status, "done")
        self.assertEqual(NitrogenRun.objects.get(pk=run.pk).result, advice["result"])

    def test_run_that_has_started_is_returned_although_its_state_is_unknown(self):
        self.service(**{f"GET /v1/runs/{recorded('advice')['id']}": httpx.ReadTimeout("slow")})
        response = self.post("advice", **BARLEY)
        self.assertEqual((response.status_code, response.json()["status"]), (202, "queued"))

    def test_errors_have_one_form(self):
        self.service()
        self.assert_refused(self.post("seasons", **BARLEY, year="soon"), 400, "INVALID_REQUEST")
        self.assert_refused(self.post("advice", **BARLEY, field_id=".."), 400, "INVALID_REQUEST")
        self.assert_refused(self.client.post(f"{API}/advice/", "{", content_type="application/json"), 400, "INVALID_REQUEST")
        self.assert_refused(self.client.put(f"{API}/advice/"), 405, "INVALID_REQUEST")
        self.assert_refused(self.client.get(f"{API}/runs/00000000-0000-0000-0000-000000000000/"), 404, "RUN_NOT_FOUND")

    def test_only_spring_barley(self):
        service = self.service()
        self.assert_refused(self.post("advice", crop="wheat"), 422, "CROP_NOT_SUPPORTED")
        self.assert_refused(self.post("seasons", crop="winter_barley", year=2017), 422, "CROP_NOT_SUPPORTED")
        self.assertEqual(service.requests, [])

    def test_refusals_of_the_service_are_passed_on(self):
        refusal = dict(detail=dict(code="OUT_OF_REGION", message="Поле вне границ Беларуси"))
        self.service(**{"POST /v1/fields": (422, refusal)})
        response = self.post("fields", lat=50, lon=20, mineral_soil=True)
        self.assertEqual((response.status_code, response.json()), (422, refusal))

    def test_failures_of_the_service(self):
        for answer, status, code in ((httpx.ConnectError("down"), 503, "SERVICE_UNAVAILABLE"), (httpx.ReadTimeout("slow"), 504, "SERVICE_TIMEOUT"),
                                     ((500, dict(detail="boom")), 502, "BAD_UPSTREAM"), ((200, b"<html>"), 502, "BAD_UPSTREAM"), ((200, []), 502, "BAD_UPSTREAM"), ((200, {}), 502, "BAD_UPSTREAM"),
                                     ((422, dict(detail=[])), 502, "BAD_UPSTREAM")):
            with self.subTest(code=code), self.assertLogs("dosing.client") if status == 502 else mock.MagicMock():
                self.service(**{"POST /v1/advice": answer})
                self.assert_refused(self.post("advice", **BARLEY), status, code)
        self.assertEqual(NitrogenRun.objects.count(), 0)

    def test_status(self):
        self.service()
        self.assertEqual(self.client.get(f"{API}/status/").json()["limits"]["first_year"], 1990)
        self.service(**{"GET /v1/meta": httpx.ConnectError("down")})
        self.assertEqual(self.client.get(f"{API}/status/").json()["state"], "unavailable")
        with override_settings(PARETO_API_URL=""):
            self.assertEqual(self.client.get(f"{API}/status/").json(), dict(state="disabled"))
            self.assert_refused(self.post("advice", **BARLEY), 503, "NITROGEN_DISABLED")
