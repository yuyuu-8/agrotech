"""Обращения к сервису дозы азота (pareto-field). Его адрес задаёт переменная PARETO_API_URL."""
import logging

import httpx
from django.conf import settings
from rest_framework.exceptions import APIException

log = logging.getLogger(__name__)
TIMEOUT = httpx.Timeout(10, connect=2)
SHORT = httpx.Timeout(2)


class ServiceError(APIException):
    """Ответ об ошибке в той же форме, что у сервиса: {"detail": {"code", "message"}}."""

    def __init__(self, status: int, code: str, message: str):
        self.status_code = status
        super().__init__(dict(detail=dict(code=code, message=message)))
        self.code = code


def is_enabled() -> bool:
    return bool(settings.PARETO_API_URL)


def call(method: str, path: str, body: dict | None = None, needs: tuple[str, ...] = (), timeout: httpx.Timeout = TIMEOUT) -> dict:
    """`needs`: ключи, без которых ответ считается испорченным."""
    if not is_enabled():
        raise ServiceError(503, "NITROGEN_DISABLED", "Расчёт дозы азота не подключён")
    try:
        # trust_env=False: сервис стоит рядом, прокси из окружения не нужен
        with httpx.Client(base_url=settings.PARETO_API_URL, timeout=timeout, trust_env=False) as http:
            response = http.request(method, path, json=body)
        answer = response.json()
    except httpx.TimeoutException:
        raise ServiceError(504, "SERVICE_TIMEOUT", "Сервис расчёта дозы не ответил вовремя") from None
    except httpx.TransportError:
        raise ServiceError(503, "SERVICE_UNAVAILABLE", "Сервис расчёта дозы не отвечает") from None
    except ValueError:
        log.error("not JSON from %s %s: status %s", method, path, response.status_code)
        raise ServiceError(502, "BAD_UPSTREAM", "Сервис расчёта дозы ответил непонятно") from None
    if response.is_success and isinstance(answer, dict) and all(key in answer for key in needs):
        return answer
    detail = answer.get("detail") if isinstance(answer, dict) else None
    if response.status_code in (404, 409, 422) and isinstance(detail, dict) and {"code", "message"} <= detail.keys():
        raise ServiceError(response.status_code, detail["code"], detail["message"])
    log.error("%s %s: status %s", method, path, response.status_code)
    raise ServiceError(502, "BAD_UPSTREAM", "Сервис расчёта дозы ответил ошибкой")
