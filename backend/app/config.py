from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(".env", "../.env"), extra="ignore")

    database_url: str = "postgresql+psycopg://karvon:karvon_dev@localhost:5432/karvon"
    redis_url: str = "redis://localhost:6379/0"
    frontend_origin: str = "http://localhost:5173"
    telegram_bot_token: str = ""
    bot_enabled: bool = False
    llm_provider: str = "gemini"
    llm_api_key: str = ""
    llm_model: str = "gemini-2.0-flash"
    llm_timeout_seconds: int = 5
    vat_rate: float = 0.12  # TASDIQLANMAGAN: yuridik tekshiruvdan o'tishi kerak
    platform_commission_rate: float = 0.0  # Pilot davrida 0% komissiya (daromad Top-joylashuv obunasidan; masshtabda 2-3%)
    demo_year: int = 2026
    demo_month: int = 12
    # True: telegram_chat_id hali bog'lanmagan (None) dispatch uchun har qanday actor_chat_id qabul qilinadi (dev/demo).
    # PRODUCTIONDA False bo'lishi shart.
    allow_unlinked_decisions: bool = True
    # Botni /start menyusi orqali ulash (invite kodsiz). FAQAT demo: productionda False
    bot_open_linking: bool = False
    bot_invite_secret: str = ""  # invite kod HMAC kaliti (.env da)
    # POST /api/demo/reset bazani o'chirib qayta yuklaydi: FAQAT demo/dev. Productionda False
    demo_reset_enabled: bool = False
    ai_rate_limit_per_minute: int = 20  # bir IP uchun /api/ai/parse-brief (LLM xarajatidan himoya)
    demo_today_day: int = 10  # 'Eng yaqin bo'sh kun' shu kundan boshlab qidiriladi (prototipdagi kabi)


    # --- Telegram Mini App ---
    miniapp_url: str = ""  # HTTPS manzil (Telegram talabi). Bo'sh: botda "Ilovada ochish" tugmasi chiqmaydi
    miniapp_auth_max_age_seconds: int = 86400  # initData shundan eski bo'lsa rad etiladi
    # FAQAT dev: brauzerda Telegram'siz sinash uchun `X-Dev-User-Id` sarlavhasi qabul qilinadi. Productionda False
    miniapp_dev_auth: bool = False

    # Internetga (tunnel/domen orqali) kelgan so'rovlarga faqat Mini App yo'llari ochiq; tashkilotchi endpoint'lari
    # (GET /api/bookings: mijoz STIR/summa) autentifikatsiyasiz, shuning uchun yopiladi. Productionda ham True qoldiring
    public_allowlist_enabled: bool = True
    miniapp_dist: str = "../miniapp/dist"  # build qilingan Mini App: bor bo'lsa backend `/tg/` da xizmat qiladi
    web_dist: str = "../frontend/dist"      # build qilingan tashkilotchi ilovasi: backend `/` da xizmat qiladi (bitta manzil)
    # Ishonchli lokal tarmoq manzillari (vergul bilan: IP yoki nom). Bu Host bilan kelgan so'rovlar "ommaviy" hisoblanmaydi:
    # tashkilotchi yo'llari ochiladi (baribir kirish talab qilinadi). Tunnel/proksi so'rovlari (cf-/x-forwarded-) har doim ommaviy.
    trusted_hosts: str = ""

    @property
    def trusted_host_set(self) -> set[str]:
        return {h.strip().lower() for h in self.trusted_hosts.split(",") if h.strip()}

    # --- Kirish (organizer/admin) ---
    auth_secret: str = ""            # JWT imzo kaliti (.env): kamida 32 belgi, tasodifiy. Bo'sh bo'lsa ilova ishga tushmaydi
    auth_session_hours: int = 8
    auth_cookie_secure: bool = False  # HTTPS orqali berilganda True (productionda majburiy)
    auth_fast_hash: bool = False      # FAQAT testlar: argon2 parametrlarini yengillashtiradi
    demo_auto_login_email: str = ""   # Demo rejim: bo'sh bo'lmasa loginsiz avtomatik sessiya beriladi
    ws_auth_timeout_seconds: float = 5.0

    # --- Production Core: To'lovlar, Media, SLA Scheduler, Email/SMS ---
    payment_webhook_secret: str = ""  # Payme/Click/Uzum webhook HMAC kaliti (.env da)
    media_storage_dir: str = "./uploads"
    media_max_bytes: int = 10 * 1024 * 1024  # 10 MB
    sla_sweep_interval_seconds: int = 300    # 0 = fonda o'chiq (testlar uchun)
    password_reset_ttl_minutes: int = 30
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = "noreply@karvon.uz"
    eskiz_email: str = ""
    eskiz_password: str = ""

    @property
    def frontend_origins(self) -> list[str]:
        """FRONTEND_ORIGIN vergul bilan bir nechta bo'lishi mumkin (sayt + Mini App manzili)."""
        return [o.strip() for o in self.frontend_origin.split(",") if o.strip()]


settings = Settings()
