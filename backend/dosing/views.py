import time
import uuid

from django.conf import settings
from django.http import Http404
from django.utils import timezone
from rest_framework.exceptions import APIException, ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from agronomy.models import Field

from . import client
from .client import ServiceError
from .models import NitrogenRun
from .serializers import CropSerializer, PlaceSerializer, RunListSerializer, RunSerializer, SeasonSerializer

HISTORY = 20
HISTORY_SECONDS = 3         # столько история ждёт сервис, чтобы обновить незавершённые расчёты
STATE = ("status", "progress", "result", "warnings", "error")


class DosingView(APIView):
    """Все ошибки раздела в одном виде: {"detail": {"code", "message"}}."""

    def handle_exception(self, exc):
        if isinstance(exc, ValidationError):
            message = "; ".join(f"{field}: {' '.join(map(str, problems))}" for field, problems in exc.detail.items())
            exc = ServiceError(400, "INVALID_REQUEST", message)
        elif isinstance(exc, Http404):
            exc = ServiceError(404, "RUN_NOT_FOUND", "Расчёт не найден")
        elif isinstance(exc, APIException) and not isinstance(exc, ServiceError):
            exc = ServiceError(exc.status_code, "INVALID_REQUEST", str(exc.detail))
        return super().handle_exception(exc)


def refresh(run: NitrogenRun, timeout=client.TIMEOUT) -> NitrogenRun:
    """Забирает состояние незавершённого расчёта; завершённый больше не запрашивается."""
    if run.is_final:
        return run
    try:
        remote = client.call("GET", f"/v1/runs/{run.remote_id}", needs=STATE, timeout=timeout)
        state = {key: remote[key] for key in STATE} | dict(error=remote["error"] or "")
    except ServiceError as error:
        if error.code != "RUN_NOT_FOUND":
            raise
        state = dict(status="lost", error="Сервис больше не хранит этот расчёт")
    # Пока шёл ответ, другой запрос мог записать готовый результат: его нельзя заменить более старым состоянием.
    NitrogenRun.objects.filter(pk=run.pk).exclude(status__in=NitrogenRun.FINAL).update(**state, updated_at=timezone.now())
    run.refresh_from_db()
    return run


def record(kind: str, remote_id: str, request: dict, place: dict | None = None) -> NitrogenRun:
    place = place or client.call("GET", f"/v1/fields/{request['field_id']}", needs=("id", "lat", "lon"))
    name = "Опорное поле под Минском" if place["id"] == "reference" else f"Поле {place['lat']}; {place['lon']}"
    field, _ = Field.objects.get_or_create(field_id=place["id"], defaults=dict(name=name))
    # Сервис возвращает уже идущий или готовый расчёт с теми же условиями, поэтому и запись одна.
    run, _ = NitrogenRun.objects.get_or_create(remote_id=remote_id, defaults=dict(
        id=uuid.UUID(remote_id), kind=kind, field=field, request=request,
        place={k: place.get(k) for k in ("id", "lat", "lon", "soil", "soil_source", "name")}))
    return run


def find(run_id: uuid.UUID) -> NitrogenRun:
    """На общем сайте копий сервера несколько, и запись могла появиться в другой: тогда расчёт берётся у сервиса дозы."""
    run = NitrogenRun.objects.filter(id=run_id).first()
    if run is None and settings.STATELESS:
        params = client.call("GET", f"/v1/runs/{run_id.hex}", needs=("params",))["params"]
        if params["method"] in NitrogenRun.Kind.values:
            run = record(params["method"], run_id.hex, {k: params[k] for k in ("field_id", "year", "x1", "x2", "theta") if k in params})
    if run is None:
        raise Http404
    return run


def start(kind: str, path: str, data: dict) -> Response:
    request = {k: v for k, v in data.items() if k != "crop"}
    place = client.call("GET", f"/v1/fields/{data['field_id']}", needs=("id", "lat", "lon"))
    run = record(kind, client.call("POST", path, request, needs=("id",))["id"], request, place)
    try:
        refresh(run, client.SHORT)
    except ServiceError:
        pass            # расчёт уже запущен, его состояние сайт спросит отдельно
    return Response(RunSerializer(run).data, status=202)


class StatusView(DosingView):
    def get(self, request):
        if not client.is_enabled():
            return Response(dict(state="disabled"))
        try:
            return Response(dict(state="ready", limits=client.call("GET", "/v1/meta"), site=settings.PARETO_SITE_URL))
        except ServiceError as error:
            return Response(dict(state="unavailable", code=error.code))


class FieldListView(DosingView):
    def post(self, request):
        place = PlaceSerializer(data=request.data)
        place.is_valid(raise_exception=True)
        return Response(client.call("POST", "/v1/fields", place.validated_data), status=202)


class FieldView(DosingView):
    def get(self, request, field_id):
        return Response(client.call("GET", f"/v1/fields/{field_id}"))


class AdviceView(DosingView):
    def post(self, request):
        body = CropSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        return start(NitrogenRun.Kind.ADVICE, "/v1/advice", body.validated_data)


class SeasonView(DosingView):
    def post(self, request):
        body = SeasonSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        return start(NitrogenRun.Kind.SEASON, "/v1/seasons", body.validated_data)


class RunListView(DosingView):
    def get(self, request):
        """История. Незавершённые расчёты обновляются, если сервис отвечает."""
        if settings.STATELESS:      # посетители разные, общая история им не нужна
            return Response([])
        runs = list(NitrogenRun.objects.select_related("field")[:HISTORY])
        deadline = time.monotonic() + HISTORY_SECONDS
        for run in runs:
            if time.monotonic() > deadline:
                break
            try:
                refresh(run, client.SHORT)
            except ServiceError:
                break
        return Response(RunListSerializer(runs, many=True).data)


class RunView(DosingView):
    def get(self, request, run_id):
        return Response(RunSerializer(refresh(find(run_id))).data)

    def delete(self, request, run_id):
        """Останавливает расчёт. Он общий: с теми же условиями его мог запустить и другой пользователь."""
        run = find(run_id)
        if not run.is_final:
            client.call("DELETE", f"/v1/runs/{run.remote_id}")
        return Response(RunSerializer(refresh(run)).data, status=202)
