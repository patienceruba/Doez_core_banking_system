"""
DOEZ CBS — Working Days Seeder
Initializes standard core banking 7-day working schedule (Mon-Sat operational, Sun closed) per institution.
"""
import uuid
from datetime import time
from typing import Dict, Any, List, Optional
from sqlalchemy.orm import Session
from app.system.models import WorkingDay
from app.institution.models import Institution

DEFAULT_WEEK_SCHEDULE = [
    {
        "day_of_week_code": "SUNDAY",
        "day_of_week_number": 0,
        "is_working": False,
        "opening_time": None,
        "closing_time": None,
    },
    {
        "day_of_week_code": "MONDAY",
        "day_of_week_number": 1,
        "is_working": True,
        "opening_time": time(8, 0),
        "closing_time": time(17, 0),
    },
    {
        "day_of_week_code": "TUESDAY",
        "day_of_week_number": 2,
        "is_working": True,
        "opening_time": time(8, 0),
        "closing_time": time(17, 0),
    },
    {
        "day_of_week_code": "WEDNESDAY",
        "day_of_week_number": 3,
        "is_working": True,
        "opening_time": time(8, 0),
        "closing_time": time(17, 0),
    },
    {
        "day_of_week_code": "THURSDAY",
        "day_of_week_number": 4,
        "is_working": True,
        "opening_time": time(8, 0),
        "closing_time": time(17, 0),
    },
    {
        "day_of_week_code": "FRIDAY",
        "day_of_week_number": 5,
        "is_working": True,
        "opening_time": time(8, 0),
        "closing_time": time(17, 0),
    },
    {
        "day_of_week_code": "SATURDAY",
        "day_of_week_number": 6,
        "is_working": True,
        "opening_time": time(8, 0),
        "closing_time": time(13, 0),
    },
]


def seed_working_days_for_institution(db: Session, institution_id: uuid.UUID) -> int:
    """Populates standard Monday-Saturday working days schedule for a single institution."""
    existing_days = {
        wd.day_of_week_number: wd
        for wd in db.query(WorkingDay).filter(WorkingDay.institution_id == institution_id).all()
    }

    inserted_count = 0
    for day_info in DEFAULT_WEEK_SCHEDULE:
        dow_num = day_info["day_of_week_number"]
        if dow_num not in existing_days:
            wd = WorkingDay(
                id=uuid.uuid4(),
                institution_id=institution_id,
                day_of_week_code=day_info["day_of_week_code"],
                day_of_week_number=dow_num,
                is_working=day_info["is_working"],
                opening_time=day_info["opening_time"],
                closing_time=day_info["closing_time"],
            )
            db.add(wd)
            inserted_count += 1

    if inserted_count > 0:
        db.commit()

    return inserted_count


def seed_working_days(db: Session, institution_id: Optional[uuid.UUID] = None) -> Dict[str, Any]:
    """Seeds working days for all institutions or a specific one."""
    if institution_id:
        institutions = db.query(Institution).filter(Institution.id == institution_id).all()
    else:
        institutions = db.query(Institution).all()

    total_inserted = 0
    for inst in institutions:
        total_inserted += seed_working_days_for_institution(db, inst.id)

    return {
        "institutions_processed": len(institutions),
        "total_days_inserted": total_inserted,
    }
