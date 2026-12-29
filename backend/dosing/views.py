from django.shortcuts import get_object_or_404
from rest_framework.response import Response
from rest_framework.views import APIView

from agronomy.models import Field

from . import client
from .client import ServiceError
from .models import NitrogenRun
from .serializers import CropSerializer, PlaceSerializer, RunListSerializer, RunSerializer, SeasonSerializer

HISTORY = 20


def refresh(run: NitrogenRun) -> NitrogenRun:
    """Забирает состояние незавершённого расчёта; завершённый больше не запрашивается."""
    if run.is_final:
        return run
    try:
        remote = client.call("GET", f"/v1/runs/{run.remote_id}")
    except ServiceError as error:
        if error.code != "RUN_NOT_FOUND":
            raise
        run.status, run.error = "lost", "Сервис больше не хранит этот расчёт"
    else:
        run.status, run.progress, run.result = remote["status"], remote["progress"], remote["result"]
        run.warnings, run.error = remote["warnings"], remote["error"] or ""
    run.save()
    return run


def start(kind: str, path: str, data: dict) -> Response:
    request = {k: v for k, v in data.items() if k != "crop"}
    place = client.call("GET", f"/v1/fields/{data['field_id']}")
    remote = client.call("POST", path, request)
    name = "Опорное поле под Минском" if place["id"] == "reference" else f"Поле {place['lat']}; {place['lon']}"
    field, _ = Field.objects.get_or_create(field_id=place["id"], defaults=dict(name=name))
    # Сервис возвращает уже идущий или готовый расчёт с теми же условиями, поэтому и запись одна.
    run, _ = NitrogenRun.objects.get_or_create(remote_id=remote["id"], defaults=dict(
        kind=kind, field=field, request=request, place={k: place.get(k) for k in ("id", "lat", "lon", "soil", "soil_source")}))
    return Response(RunSerializer(refresh(run)).data, status=202)


class StatusView(APIView):
    def get(self, request):
        if not client.is_enabled():
            return Response(dict(state="disabled"))
        try:
            return Response(dict(state="ready", limits=client.call("GET", "/v1/meta")))
        except ServiceError as error:
            return Response(dict(state="unavailable", code=error.code))


class FieldListView(APIView):
    def post(self, request):
        place = PlaceSerializer(data=request.data)
        place.is_valid(raise_exception=True)
        return Response(client.call("POST", "/v1/fields", place.validated_data), status=202)


class FieldView(APIView):
    def get(self, request, field_id):
        return Response(client.call("GET", f"/v1/fields/{field_id}"))


class AdviceView(APIView):
    def post(self, request):
        body = CropSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        return start(NitrogenRun.Kind.ADVICE, "/v1/advice", body.validated_data)


class SeasonView(APIView):
    def post(self, request):
        body = SeasonSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        return start(NitrogenRun.Kind.SEASON, "/v1/seasons", body.validated_data)


class RunListView(APIView):
    def get(self, request):
        """История. Незавершённые расчёты обновляются, если сервис отвечает."""
        runs = list(NitrogenRun.objects.select_related("field")[:HISTORY])
        try:
            for run in runs:
                refresh(run)
        except ServiceError:
            pass
        return Response(RunListSerializer(runs, many=True).data)


class RunView(APIView):
    def get(self, request, run_id):
        return Response(RunSerializer(refresh(get_object_or_404(NitrogenRun, id=run_id))).data)

    def delete(self, request, run_id):
        """Останавливает расчёт. Он общий: с теми же условиями его мог запустить и другой пользователь."""
        run = get_object_or_404(NitrogenRun, id=run_id)
        if not run.is_final:
            client.call("DELETE", f"/v1/runs/{run.remote_id}")
        return Response(RunSerializer(refresh(run)).data, status=202)
