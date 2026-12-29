import uuid

from django.db import models


class NitrogenRun(models.Model):
    """Расчёт сервиса дозы азота. Готовый результат хранится здесь и доступен без самого сервиса."""

    class Kind(models.TextChoices):
        ADVICE = "advice", "Совет о дозе"
        SEASON = "season", "Прошлый сезон"

    FINAL = ("done", "failed", "cancelled", "interrupted", "lost")

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    remote_id = models.CharField(max_length=64, unique=True)
    kind = models.CharField(max_length=10, choices=Kind.choices)
    field = models.ForeignKey("agronomy.Field", on_delete=models.PROTECT, related_name="nitrogen_runs")
    place = models.JSONField(help_text="Координаты и почва поля на момент запуска")
    request = models.JSONField()
    status = models.CharField(max_length=12, default="queued")
    progress = models.JSONField(null=True)
    result = models.JSONField(null=True)
    warnings = models.JSONField(default=list)
    error = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    @property
    def is_final(self) -> bool:
        return self.status in self.FINAL

    def __str__(self) -> str:
        return f"{self.get_kind_display()}, {self.field_id}, {self.status}"
