"""Administrator uchun: python -m app.bot.invite <entity_id> [...]   (venue/hotel/addon ID)"""
import sys

from .linking import invite_payload

if __name__ == "__main__":
    for eid in sys.argv[1:]:
        print(f"{eid}\t/start {invite_payload(eid)}")
