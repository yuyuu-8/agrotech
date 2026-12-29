"""Проверяется только то, чего не знает сервис: культура и форма запроса.
Границы доз, лет и региона проверяет он сам, чтобы правила не разошлись."""
from rest_framework import serializers

from .client import ServiceError
from .models import NitrogenRun

SUPPORTED_CROP = "spring_barley"


class PlaceSerializer(serializers.Serializer):
    lat = serializers.FloatField()
    lon = serializers.FloatField()
    soil = serializers.ChoiceField(["field", "reference"], default="field")
    mineral_soil = serializers.BooleanField()


class CropSerializer(serializers.Serializer):
    crop = serializers.CharField(max_length=50)
    field_id = serializers.RegexField(r"^[0-9a-z][0-9a-z_.-]{0,39}$", default="reference")

    def validate_crop(self, value: str) -> str:
        if value != SUPPORTED_CROP:
            raise ServiceError(422, "CROP_NOT_SUPPORTED", "Доза рассчитывается только для ярового ячменя: на его опытах настроена модель")
        return value


class SeasonSerializer(CropSerializer):
    year = serializers.IntegerField()
    x1 = serializers.FloatField(default=60)
    x2 = serializers.FloatField(default=10)
    theta = serializers.CharField(max_length=20, default="main")


class RunSerializer(serializers.ModelSerializer):
    class Meta:
        model = NitrogenRun
        fields = ["id", "kind", "place", "request", "status", "progress", "result", "warnings", "error", "created_at"]


class RunListSerializer(RunSerializer):
    class Meta(RunSerializer.Meta):
        fields = ["id", "kind", "place", "request", "status", "created_at"]
