"""Yagona xato formati (00-hujjat 9.1): {"error": {"code": ..., "message": <o'zbekcha>}}."""
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


class AppError(Exception):
    def __init__(self, status: int, code: str, message: str):
        self.status, self.code, self.message = status, code, message


def _body(code: str, message: str) -> dict:
    return {"error": {"code": code, "message": message}}


def install(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app_error(_: Request, e: AppError):
        return JSONResponse(status_code=e.status, content=_body(e.code, e.message))

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, e: RequestValidationError):
        # ichki tafsilotni (maydon nomlari, qiymatlar) foydalanuvchiga chiqarmaymiz
        return JSONResponse(status_code=422, content=_body("VALIDATION_ERROR", "So‘rov parametrlari noto‘g‘ri. Qiymatlarni tekshirib qayta urinib ko‘ring."))
