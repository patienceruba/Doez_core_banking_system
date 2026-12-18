import uuid
from decimal import Decimal
from datetime import datetime, date
from typing import List, Optional, Tuple, Dict
from sqlalchemy.orm import Session
from sqlalchemy import func
from fastapi import HTTPException, status

from app.assets import models, schemas
from app.gl import models as gl_models, schemas as gl_schemas, services as gl_services
from app.institution.models import Branch


# ── Category Services ──

def get_category_by_id(db: Session, category_id: uuid.UUID) -> Optional[models.AssetCategory]:
    return db.query(models.AssetCategory).filter(models.AssetCategory.id == category_id).first()


def _load_gl_accounts_map(cbs_db: Optional[Session], gl_ids: set[uuid.UUID]) -> dict[uuid.UUID, gl_models.ChartOfAccount]:
    if not cbs_db or not gl_ids:
        return {}
    rows = cbs_db.query(gl_models.ChartOfAccount).filter(gl_models.ChartOfAccount.id.in_(gl_ids)).all()
    return {row.id: row for row in rows}


def _load_branches_map(cbs_db: Optional[Session], branch_ids: set[uuid.UUID]) -> dict[uuid.UUID, Branch]:
    if not cbs_db or not branch_ids:
        return {}
    rows = cbs_db.query(Branch).filter(Branch.id.in_(branch_ids)).all()
    return {row.id: row for row in rows}


def list_categories(
    db: Session,
    institution_id: uuid.UUID,
    is_active: Optional[bool] = None,
    cbs_db: Optional[Session] = None,
) -> List[schemas.AssetCategoryOut]:
    query = db.query(models.AssetCategory).filter(models.AssetCategory.institution_id == institution_id)
    if is_active is not None:
        query = query.filter(models.AssetCategory.is_active == is_active)
    cats = query.order_by(models.AssetCategory.name.asc()).all()

    gl_ids: set[uuid.UUID] = set()
    for c in cats:
        for gl_id in (c.asset_gl_account_id, c.accumulated_depreciation_gl_account_id, c.depreciation_expense_gl_account_id):
            if gl_id:
                gl_ids.add(gl_id)
    gl_map = _load_gl_accounts_map(cbs_db, gl_ids)

    result = []
    for c in cats:
        out = schemas.AssetCategoryOut.model_validate(c)
        asset_gl = gl_map.get(c.asset_gl_account_id) if c.asset_gl_account_id else None
        if asset_gl:
            out.asset_gl_name = asset_gl.name
            out.asset_gl_code = asset_gl.code
        acc_gl = gl_map.get(c.accumulated_depreciation_gl_account_id) if c.accumulated_depreciation_gl_account_id else None
        if acc_gl:
            out.accumulated_depreciation_gl_name = acc_gl.name
            out.accumulated_depreciation_gl_code = acc_gl.code
        exp_gl = gl_map.get(c.depreciation_expense_gl_account_id) if c.depreciation_expense_gl_account_id else None
        if exp_gl:
            out.depreciation_expense_gl_name = exp_gl.name
            out.depreciation_expense_gl_code = exp_gl.code
        result.append(out)
    return result


def create_category(db: Session, payload: schemas.AssetCategoryCreate) -> models.AssetCategory:
    existing = db.query(models.AssetCategory).filter(
        models.AssetCategory.institution_id == payload.institution_id,
        models.AssetCategory.code == payload.code.upper().strip()
    ).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Category with code '{payload.code}' already exists for this institution."
        )

    cat = models.AssetCategory(
        institution_id=payload.institution_id,
        code=payload.code.upper().strip(),
        name=payload.name.strip(),
        description=payload.description,
        default_useful_life_months=payload.default_useful_life_months,
        depreciation_method=payload.depreciation_method,
        default_annual_depreciation_rate=payload.default_annual_depreciation_rate or Decimal("0"),
        asset_gl_account_id=payload.asset_gl_account_id,
        accumulated_depreciation_gl_account_id=payload.accumulated_depreciation_gl_account_id,
        depreciation_expense_gl_account_id=payload.depreciation_expense_gl_account_id,
        gain_loss_gl_account_id=payload.gain_loss_gl_account_id,
        is_active=payload.is_active
    )
    db.add(cat)
    db.commit()
    db.refresh(cat)
    return cat


def update_category(db: Session, category_id: uuid.UUID, payload: schemas.AssetCategoryUpdate) -> models.AssetCategory:
    cat = get_category_by_id(db, category_id)
    if not cat:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset category not found")

    update_data = payload.model_dump(exclude_unset=True)
    for field, val in update_data.items():
        setattr(cat, field, val)

    cat.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(cat)
    return cat


def seed_default_categories(db: Session, institution_id: uuid.UUID, cbs_db: Optional[Session] = None) -> List[models.AssetCategory]:
    """Auto-provisions standard IFRS/CBS asset classes with automatic GL mapping."""
    gl_db = cbs_db or db
    # Find standard GL accounts by codes
    def find_gl(code: str) -> Optional[uuid.UUID]:
        acc = gl_db.query(gl_models.ChartOfAccount).filter(
            gl_models.ChartOfAccount.institution_id == institution_id,
            gl_models.ChartOfAccount.code == code
        ).first()
        return acc.id if acc else None

    # Acc. Dep contra-asset GL 1590
    acc_dep_gl_id = find_gl("1590")
    # General Dep Expense GL 5420, Building Dep Expense 5410
    dep_exp_gen_id = find_gl("5420")
    dep_exp_bld_id = find_gl("5410")
    gain_loss_gl_id = find_gl("4220") or find_gl("5600")

    defaults = [
        {
            "code": "IT_EQUIP",
            "name": "IT, Computers & Network Hardware",
            "description": "Servers, laptops, network routers, biometric scanners, switches and workstations",
            "useful_life": 36,  # 3 years
            "method": "STRAIGHT_LINE",
            "asset_gl": find_gl("1520"),
            "dep_exp_gl": dep_exp_gen_id
        },
        {
            "code": "FURN_FIXT",
            "name": "Office Furniture, Fixtures & Fittings",
            "description": "Desks, chairs, teller counters, conference tables, cabinets and interior fixtures",
            "useful_life": 60,  # 5 years
            "method": "STRAIGHT_LINE",
            "asset_gl": find_gl("1530"),
            "dep_exp_gl": dep_exp_gen_id
        },
        {
            "code": "VEHICLES",
            "name": "Motor Vehicles & Cash Escort Vans",
            "description": "Staff utility vehicles, armored cash-in-transit (CIT) vans, and field motorcycles",
            "useful_life": 60,  # 5 years
            "method": "STRAIGHT_LINE",
            "asset_gl": find_gl("1540"),
            "dep_exp_gl": dep_exp_gen_id
        },
        {
            "code": "BUILDINGS",
            "name": "Land, Buildings & Leaseholds",
            "description": "Head office buildings, owned branch premises and substantial leasehold capitalizations",
            "useful_life": 360,  # 30 years
            "method": "STRAIGHT_LINE",
            "asset_gl": find_gl("1510"),
            "dep_exp_gl": dep_exp_bld_id
        },
        {
            "code": "PLANT_MACH",
            "name": "Power Generators, ATMs & Vault Equipment",
            "description": "Heavy backup diesel generators, solar inverters, branch vault doors, ATMs and safes",
            "useful_life": 84,  # 7 years
            "method": "STRAIGHT_LINE",
            "asset_gl": find_gl("1500") or find_gl("1520"),
            "dep_exp_gl": dep_exp_gen_id
        },
        {
            "code": "SOFTWARE",
            "name": "Core Banking & Enterprise Software",
            "description": "Core banking system licenses, database enterprise engines, security appliances",
            "useful_life": 36,  # 3 years
            "method": "STRAIGHT_LINE",
            "asset_gl": find_gl("1520"),
            "dep_exp_gl": dep_exp_gen_id
        }
    ]

    created = []
    for d in defaults:
        existing = db.query(models.AssetCategory).filter(
            models.AssetCategory.institution_id == institution_id,
            models.AssetCategory.code == d["code"]
        ).first()
        if not existing:
            cat = models.AssetCategory(
                institution_id=institution_id,
                code=d["code"],
                name=d["name"],
                description=d["description"],
                default_useful_life_months=d["useful_life"],
                depreciation_method=d["method"],
                asset_gl_account_id=d["asset_gl"],
                accumulated_depreciation_gl_account_id=acc_dep_gl_id,
                depreciation_expense_gl_account_id=d["dep_exp_gl"],
                gain_loss_gl_account_id=gain_loss_gl_id,
                is_active=True
            )
            db.add(cat)
            created.append(cat)
        else:
            # Update GL accounts if missing
            if not existing.accumulated_depreciation_gl_account_id and acc_dep_gl_id:
                existing.accumulated_depreciation_gl_account_id = acc_dep_gl_id
            if not existing.asset_gl_account_id and d["asset_gl"]:
                existing.asset_gl_account_id = d["asset_gl"]
            if not existing.depreciation_expense_gl_account_id and d["dep_exp_gl"]:
                existing.depreciation_expense_gl_account_id = d["dep_exp_gl"]

    db.commit()
    return created


# ── Asset Register Services ──

def get_asset_by_id(db: Session, asset_id: uuid.UUID) -> Optional[models.Asset]:
    return db.query(models.Asset).filter(models.Asset.id == asset_id).first()


def generate_asset_number(db: Session, institution_id: uuid.UUID) -> str:
    year = datetime.utcnow().year
    prefix = f"AST-{year}-"
    last_asset = db.query(models.Asset).filter(
        models.Asset.institution_id == institution_id,
        models.Asset.asset_number.like(f"{prefix}%")
    ).order_by(models.Asset.asset_number.desc()).first()

    if last_asset and last_asset.asset_number:
        try:
            seq = int(last_asset.asset_number.split("-")[-1]) + 1
        except Exception:
            seq = 1
    else:
        seq = 1
    return f"{prefix}{seq:04d}"


def create_asset(db: Session, payload: schemas.AssetCreate, user_id: Optional[uuid.UUID] = None) -> models.Asset:
    category = get_category_by_id(db, payload.category_id)
    if not category:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset category not found")

    # Generate asset tag/number if not given
    asset_number = payload.asset_number
    if not asset_number:
        asset_number = generate_asset_number(db, payload.institution_id)

    # Check for unique asset tag
    dup = db.query(models.Asset).filter(
        models.Asset.institution_id == payload.institution_id,
        models.Asset.asset_number == asset_number
    ).first()
    if dup:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Asset with tag/number '{asset_number}' already exists."
        )

    # Initial book value equals acquisition cost
    cost = payload.acquisition_cost
    salvage = payload.salvage_value or Decimal("0")
    if salvage >= cost:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Salvage value must be strictly less than acquisition cost."
        )

    useful_life = payload.useful_life_months or category.default_useful_life_months
    method = payload.depreciation_method or category.depreciation_method

    # Resolve GL accounts (fallback to category defaults)
    asset_gl = payload.asset_gl_account_id or category.asset_gl_account_id
    acc_dep_gl = payload.accumulated_depreciation_gl_account_id or category.accumulated_depreciation_gl_account_id
    dep_exp_gl = payload.depreciation_expense_gl_account_id or category.depreciation_expense_gl_account_id
    gain_loss_gl = payload.gain_loss_gl_account_id or category.gain_loss_gl_account_id

    asset = models.Asset(
        institution_id=payload.institution_id,
        branch_id=payload.branch_id,
        category_id=payload.category_id,
        asset_number=asset_number,
        name=payload.name.strip(),
        description=payload.description,
        serial_number=payload.serial_number,
        model=payload.model,
        location=payload.location,
        custodian_name=payload.custodian_name,
        acquisition_date=payload.acquisition_date or date.today(),
        acquisition_cost=cost,
        salvage_value=salvage,
        currency_code=payload.currency_code or "RWF",
        useful_life_months=useful_life,
        depreciation_method=method,
        annual_depreciation_rate=payload.annual_depreciation_rate,
        status_code=payload.status_code or "ACTIVE",
        accumulated_depreciation=Decimal("0"),
        current_book_value=cost,
        asset_gl_account_id=asset_gl,
        accumulated_depreciation_gl_account_id=acc_dep_gl,
        depreciation_expense_gl_account_id=dep_exp_gl,
        gain_loss_gl_account_id=gain_loss_gl,
        created_by=user_id
    )

    db.add(asset)
    db.commit()
    db.refresh(asset)
    return asset


def update_asset(db: Session, asset_id: uuid.UUID, payload: schemas.AssetUpdate) -> models.Asset:
    asset = get_asset_by_id(db, asset_id)
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found")

    if asset.status_code == "DISPOSED":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Cannot edit a disposed asset.")

    update_data = payload.model_dump(exclude_unset=True)
    for field, val in update_data.items():
        setattr(asset, field, val)

    asset.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(asset)
    return asset


def list_assets(
    db: Session,
    institution_id: uuid.UUID,
    category_id: Optional[uuid.UUID] = None,
    branch_id: Optional[uuid.UUID] = None,
    status_code: Optional[str] = None,
    search: Optional[str] = None,
    cbs_db: Optional[Session] = None,
) -> List[schemas.AssetOut]:
    query = db.query(models.Asset).filter(models.Asset.institution_id == institution_id)

    if category_id:
        query = query.filter(models.Asset.category_id == category_id)
    if branch_id:
        query = query.filter(models.Asset.branch_id == branch_id)
    if status_code:
        query = query.filter(models.Asset.status_code == status_code)
    if search:
        search_pattern = f"%{search}%"
        query = query.filter(
            (models.Asset.name.ilike(search_pattern)) |
            (models.Asset.asset_number.ilike(search_pattern)) |
            (models.Asset.serial_number.ilike(search_pattern)) |
            (models.Asset.custodian_name.ilike(search_pattern))
        )

    assets = query.order_by(models.Asset.acquisition_date.desc(), models.Asset.asset_number.asc()).all()

    branch_ids = {a.branch_id for a in assets if a.branch_id}
    gl_ids: set[uuid.UUID] = set()
    for a in assets:
        cat = a.category
        for gl_id in (
            a.asset_gl_account_id or (cat.asset_gl_account_id if cat else None),
            a.accumulated_depreciation_gl_account_id or (cat.accumulated_depreciation_gl_account_id if cat else None),
            a.depreciation_expense_gl_account_id or (cat.depreciation_expense_gl_account_id if cat else None),
        ):
            if gl_id:
                gl_ids.add(gl_id)

    branch_map = _load_branches_map(cbs_db, branch_ids)
    gl_map = _load_gl_accounts_map(cbs_db, gl_ids)

    results = []
    for a in assets:
        out = schemas.AssetOut.model_validate(a)
        if a.category:
            out.category_name = a.category.name
        if a.branch_id and a.branch_id in branch_map:
            out.branch_name = branch_map[a.branch_id].name

        # Resolve GL names
        asset_gl_id = a.asset_gl_account_id or (a.category.asset_gl_account_id if a.category else None)
        gl_acc = gl_map.get(asset_gl_id) if asset_gl_id else None
        if gl_acc:
            out.asset_gl_name = f"{gl_acc.code} - {gl_acc.name}"

        acc_gl_id = a.accumulated_depreciation_gl_account_id or (a.category.accumulated_depreciation_gl_account_id if a.category else None)
        acc_gl = gl_map.get(acc_gl_id) if acc_gl_id else None
        if acc_gl:
            out.accumulated_depreciation_gl_name = f"{acc_gl.code} - {acc_gl.name}"

        exp_gl_id = a.depreciation_expense_gl_account_id or (a.category.depreciation_expense_gl_account_id if a.category else None)
        exp_gl = gl_map.get(exp_gl_id) if exp_gl_id else None
        if exp_gl:
            out.depreciation_expense_gl_name = f"{exp_gl.code} - {exp_gl.name}"

        results.append(out)

    return results


def get_asset_detail(db: Session, asset_id: uuid.UUID, cbs_db: Optional[Session] = None) -> schemas.AssetDetailOut:
    asset = get_asset_by_id(db, asset_id)
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found")

    out = schemas.AssetDetailOut.model_validate(asset)
    if asset.category:
        out.category_name = asset.category.name
    if asset.branch_id and cbs_db:
        branch = cbs_db.query(Branch).filter(Branch.id == asset.branch_id).first()
        if branch:
            out.branch_name = branch.name

    # Historical entries
    history_entries = db.query(models.AssetDepreciationEntry).filter(
        models.AssetDepreciationEntry.asset_id == asset_id
    ).order_by(models.AssetDepreciationEntry.period_date.asc()).all()
    out.depreciation_history = [schemas.AssetDepreciationEntryOut.model_validate(e) for e in history_entries]

    # Forecast / projected schedule
    out.depreciation_schedule = generate_depreciation_schedule(asset, history_entries)
    return out


# ── Schedule Projection Generator ──

def generate_depreciation_schedule(
    asset: models.Asset,
    existing_history: Optional[List[models.AssetDepreciationEntry]] = None
) -> List[schemas.DepreciationScheduleForecastItem]:
    schedule: List[schemas.DepreciationScheduleForecastItem] = []

    # Map existing history
    history_by_month: Dict[str, models.AssetDepreciationEntry] = {}
    if existing_history:
        for h in existing_history:
            history_by_month[h.period_name] = h

    cost = Decimal(str(asset.acquisition_cost))
    salvage = Decimal(str(asset.salvage_value))
    depreciable_base = cost - salvage
    months = max(1, asset.useful_life_months)
    monthly_slm = round(depreciable_base / Decimal(months), 2)

    cur_book = cost
    acc_dep = Decimal("0")

    # Start from acquisition month
    curr_year = asset.acquisition_date.year
    curr_month = asset.acquisition_date.month

    for idx in range(1, months + 1):
        # Calculate last day of this month
        if curr_month == 12:
            next_month_start = date(curr_year + 1, 1, 1)
        else:
            next_month_start = date(curr_year, curr_month + 1, 1)
        import datetime as dt
        period_dt = next_month_start - dt.timedelta(days=1)
        period_str = period_dt.strftime("%b-%Y").upper()

        if period_str in history_by_month:
            hist = history_by_month[period_str]
            schedule.append(schemas.DepreciationScheduleForecastItem(
                month_index=idx,
                period_date=hist.period_date,
                period_name=hist.period_name,
                beginning_book_value=hist.beginning_book_value,
                depreciation_amount=hist.depreciation_amount,
                accumulated_depreciation=hist.accumulated_depreciation_after,
                ending_book_value=hist.ending_book_value,
                is_historical=True
            ))
            cur_book = hist.ending_book_value
            acc_dep = hist.accumulated_depreciation_after
        else:
            beg_book = cur_book
            if asset.depreciation_method == "REDUCING_BALANCE" and asset.annual_depreciation_rate:
                rate_mth = (Decimal(str(asset.annual_depreciation_rate)) / Decimal("100")) / Decimal("12")
                dep_amt = round(cur_book * rate_mth, 2)
            else:
                dep_amt = monthly_slm

            # Cap at salvage value
            max_allowed = max(Decimal("0"), cur_book - salvage)
            if dep_amt > max_allowed:
                dep_amt = max_allowed

            # If last month, clean up any rounding difference
            if idx == months:
                dep_amt = max_allowed

            acc_dep += dep_amt
            cur_book = beg_book - dep_amt

            schedule.append(schemas.DepreciationScheduleForecastItem(
                month_index=idx,
                period_date=period_dt,
                period_name=period_str,
                beginning_book_value=beg_book,
                depreciation_amount=dep_amt,
                accumulated_depreciation=acc_dep,
                ending_book_value=cur_book,
                is_historical=False
            ))

        # Advance month
        if curr_month == 12:
            curr_month = 1
            curr_year += 1
        else:
            curr_month += 1

    return schedule


# ── Depreciation Run & General Ledger Posting ──

def run_depreciation(
    db: Session,
    institution_id: uuid.UUID,
    period_date: Optional[date] = None,
    notes: Optional[str] = None,
    user_id: Optional[uuid.UUID] = None,
    cbs_db: Optional[Session] = None,
) -> schemas.DepreciationRunOut:
    """
    Executes a periodic depreciation batch run across all eligible active assets.
    Automatically generates and posts a balanced General Ledger journal entry:
      DR: Depreciation Expense GL
      CR: Accumulated Depreciation GL
    """
    import datetime as dt

    # Default to last day of current month if not provided
    if not period_date:
        today = date.today()
        if today.month == 12:
            next_m = date(today.year + 1, 1, 1)
        else:
            next_m = date(today.year, today.month + 1, 1)
        period_date = next_m - dt.timedelta(days=1)

    period_name = period_date.strftime("%b-%Y").upper()

    # Prevent duplicate runs in the same month
    existing_run = db.query(models.AssetDepreciationRun).filter(
        models.AssetDepreciationRun.institution_id == institution_id,
        models.AssetDepreciationRun.period_name == period_name,
        models.AssetDepreciationRun.status == "COMPLETED"
    ).first()
    if existing_run:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Depreciation run for period '{period_name}' has already been executed on {existing_run.run_date}."
        )

    # Find active assets eligible for depreciation
    assets = db.query(models.Asset).filter(
        models.Asset.institution_id == institution_id,
        models.Asset.status_code == "ACTIVE",
        models.Asset.acquisition_date <= period_date,
        models.Asset.current_book_value > models.Asset.salvage_value
    ).all()

    if not assets:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"No eligible active assets found for depreciation period '{period_name}'."
        )

    # Initialize Run record
    dep_run = models.AssetDepreciationRun(
        institution_id=institution_id,
        run_date=date.today(),
        period_name=period_name,
        period_date=period_date,
        assets_count=0,
        total_depreciation_amount=Decimal("0"),
        currency_code="RWF",
        status="COMPLETED",
        notes=notes,
        executed_by=user_id
    )
    db.add(dep_run)
    db.flush()

    processed_count = 0
    total_run_depreciation = Decimal("0")
    gl_debit_sums: Dict[uuid.UUID, Decimal] = {}   # Depreciation Expense GL -> Amount
    gl_credit_sums: Dict[uuid.UUID, Decimal] = {}  # Accumulated Depreciation GL -> Amount
    entries_to_add: List[models.AssetDepreciationEntry] = []

    for a in assets:
        # Check if this asset already has an entry for this period
        already_done = db.query(models.AssetDepreciationEntry).filter(
            models.AssetDepreciationEntry.asset_id == a.id,
            models.AssetDepreciationEntry.period_name == period_name
        ).first()
        if already_done:
            continue

        beg_book = Decimal(str(a.current_book_value))
        cost = Decimal(str(a.acquisition_cost))
        salvage = Decimal(str(a.salvage_value))
        months = max(1, a.useful_life_months)

        if a.depreciation_method == "REDUCING_BALANCE" and a.annual_depreciation_rate:
            rate_mth = (Decimal(str(a.annual_depreciation_rate)) / Decimal("100")) / Decimal("12")
            dep_amt = round(beg_book * rate_mth, 2)
        else:
            dep_amt = round((cost - salvage) / Decimal(months), 2)

        # Cap at salvage value
        max_allowed = max(Decimal("0"), beg_book - salvage)
        if dep_amt > max_allowed:
            dep_amt = max_allowed

        if dep_amt <= 0:
            continue

        acc_after = Decimal(str(a.accumulated_depreciation)) + dep_amt
        end_book = beg_book - dep_amt

        # Update Asset state
        a.accumulated_depreciation = acc_after
        a.current_book_value = end_book
        a.last_depreciation_date = period_date
        if end_book <= salvage:
            a.status_code = "FULLY_DEPRECIATED"
        a.updated_at = datetime.utcnow()

        # Create individual entry
        entry = models.AssetDepreciationEntry(
            asset_id=a.id,
            institution_id=institution_id,
            depreciation_run_id=dep_run.id,
            period_date=period_date,
            period_name=period_name,
            beginning_book_value=beg_book,
            depreciation_amount=dep_amt,
            accumulated_depreciation_after=acc_after,
            ending_book_value=end_book,
            is_posted=True
        )
        entries_to_add.append(entry)

        processed_count += 1
        total_run_depreciation += dep_amt

        # Group GL amounts
        exp_gl_id = a.depreciation_expense_gl_account_id or (a.category.depreciation_expense_gl_account_id if a.category else None)
        acc_gl_id = a.accumulated_depreciation_gl_account_id or (a.category.accumulated_depreciation_gl_account_id if a.category else None)

        if exp_gl_id and acc_gl_id:
            gl_debit_sums[exp_gl_id] = gl_debit_sums.get(exp_gl_id, Decimal("0")) + dep_amt
            gl_credit_sums[acc_gl_id] = gl_credit_sums.get(acc_gl_id, Decimal("0")) + dep_amt

    if processed_count == 0 or total_run_depreciation <= 0:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"All eligible assets for '{period_name}' have already been depreciated."
        )

    for e in entries_to_add:
        db.add(e)

    dep_run.assets_count = processed_count
    dep_run.total_depreciation_amount = total_run_depreciation

    # Post balanced Journal Entry to General Ledger
    created_je = None
    if gl_debit_sums and gl_credit_sums:
        total_dr = sum(gl_debit_sums.values())
        total_cr = sum(gl_credit_sums.values())

        if total_dr == total_cr and total_dr > 0:
            lines = []
            for gl_id, amt in gl_debit_sums.items():
                lines.append(gl_schemas.JournalEntryLineCreate(
                    gl_account_id=gl_id,
                    debit_amount=amt,
                    credit_amount=Decimal("0"),
                    narrative=f"Monthly Depreciation Expense - {period_name}"
                ))
            for gl_id, amt in gl_credit_sums.items():
                lines.append(gl_schemas.JournalEntryLineCreate(
                    gl_account_id=gl_id,
                    debit_amount=Decimal("0"),
                    credit_amount=amt,
                    narrative=f"Accumulated Depreciation Allowance - {period_name}"
                ))

            je_payload = gl_schemas.JournalEntryCreate(
                institution_id=institution_id,
                entry_date=period_date,
                description=f"Fixed Assets Monthly Depreciation Run - {period_name} ({processed_count} assets)",
                currency_code="RWF",
                created_by=user_id,
                auto_post=True,
                lines=lines
            )
            gl_db = cbs_db or db
            created_je = gl_services.create_journal_entry(gl_db, je_payload)
            dep_run.journal_entry_id = created_je.id

            for e in entries_to_add:
                e.journal_entry_id = created_je.id

    db.commit()
    db.refresh(dep_run)

    out = schemas.DepreciationRunOut.model_validate(dep_run)
    if created_je:
        out.journal_entry_number = created_je.entry_number
    return out


def list_depreciation_runs(
    db: Session,
    institution_id: uuid.UUID,
    cbs_db: Optional[Session] = None,
) -> List[schemas.DepreciationRunOut]:
    runs = db.query(models.AssetDepreciationRun).filter(
        models.AssetDepreciationRun.institution_id == institution_id
    ).order_by(models.AssetDepreciationRun.period_date.desc()).all()

    je_ids = {r.journal_entry_id for r in runs if r.journal_entry_id}
    je_map: dict[uuid.UUID, gl_models.JournalEntry] = {}
    if cbs_db and je_ids:
        jes = cbs_db.query(gl_models.JournalEntry).filter(gl_models.JournalEntry.id.in_(je_ids)).all()
        je_map = {je.id: je for je in jes}

    results = []
    for r in runs:
        out = schemas.DepreciationRunOut.model_validate(r)
        if r.journal_entry_id and r.journal_entry_id in je_map:
            out.journal_entry_number = je_map[r.journal_entry_id].entry_number
        results.append(out)
    return results


# ── Asset Disposal & Write-off ──

def dispose_asset(
    db: Session,
    asset_id: uuid.UUID,
    payload: schemas.AssetDisposeRequest,
    user_id: Optional[uuid.UUID] = None,
    cbs_db: Optional[Session] = None,
) -> schemas.AssetOut:
    """
    Handles asset retirement/disposal and posts the corresponding GL journal entry:
      DR: Cash / Bank (Proceeds, if > 0)
      DR: Accumulated Depreciation GL (clears accumulated depreciation)
      CR: Fixed Asset Cost GL (clears original cost)
      DR / CR: Loss / Gain on Asset Disposal GL
    """
    asset = get_asset_by_id(db, asset_id)
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Asset not found")

    if asset.status_code == "DISPOSED":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Asset is already marked as disposed.")

    cost = Decimal(str(asset.acquisition_cost))
    acc_dep = Decimal(str(asset.accumulated_depreciation))
    nbv = cost - acc_dep
    proceeds = payload.disposal_proceeds or Decimal("0")
    gain_or_loss = proceeds - nbv  # Positive = Gain, Negative = Loss

    # Resolve GL accounts
    asset_gl_id = asset.asset_gl_account_id or (asset.category.asset_gl_account_id if asset.category else None)
    acc_gl_id = asset.accumulated_depreciation_gl_account_id or (asset.category.accumulated_depreciation_gl_account_id if asset.category else None)
    gain_loss_gl_id = asset.gain_loss_gl_account_id or (asset.category.gain_loss_gl_account_id if asset.category else None)

    # Cash / Bank GL for proceeds (fallback to Teller/Vault 1011 or domestic bank 1031)
    gl_db = cbs_db or db
    settlement_gl_id = payload.settlement_gl_account_id
    if not settlement_gl_id and proceeds > 0:
        cash_gl = gl_db.query(gl_models.ChartOfAccount).filter(
            gl_models.ChartOfAccount.institution_id == asset.institution_id,
            gl_models.ChartOfAccount.code.in_(["1011", "1012", "1031"])
        ).first()
        if cash_gl:
            settlement_gl_id = cash_gl.id

    created_je = None
    if asset_gl_id and acc_gl_id:
        lines = []
        # 1. DR Settlement Account with Proceeds (if any)
        if proceeds > 0 and settlement_gl_id:
            lines.append(gl_schemas.JournalEntryLineCreate(
                gl_account_id=settlement_gl_id,
                debit_amount=proceeds,
                credit_amount=Decimal("0"),
                narrative=f"Disposal proceeds for asset {asset.asset_number} ({asset.name})"
            ))

        # 2. DR Accumulated Depreciation to clear contra-asset
        if acc_dep > 0:
            lines.append(gl_schemas.JournalEntryLineCreate(
                gl_account_id=acc_gl_id,
                debit_amount=acc_dep,
                credit_amount=Decimal("0"),
                narrative=f"Clear accumulated depreciation for asset {asset.asset_number}"
            ))

        # 3. CR Fixed Asset Cost to clear historical balance
        lines.append(gl_schemas.JournalEntryLineCreate(
            gl_account_id=asset_gl_id,
            debit_amount=Decimal("0"),
            credit_amount=cost,
            narrative=f"Clear gross cost on disposal of asset {asset.asset_number}"
        ))

        # 4. Balancing Line: Gain or Loss on Disposal
        if gain_or_loss != 0 and gain_loss_gl_id:
            if gain_or_loss > 0:
                # Net Gain -> Credit
                lines.append(gl_schemas.JournalEntryLineCreate(
                    gl_account_id=gain_loss_gl_id,
                    debit_amount=Decimal("0"),
                    credit_amount=gain_or_loss,
                    narrative=f"Gain on disposal of asset {asset.asset_number}"
                ))
            else:
                # Net Loss -> Debit
                lines.append(gl_schemas.JournalEntryLineCreate(
                    gl_account_id=gain_loss_gl_id,
                    debit_amount=abs(gain_or_loss),
                    credit_amount=Decimal("0"),
                    narrative=f"Loss on disposal of asset {asset.asset_number}"
                ))

        # Validate line balance
        tot_dr = sum(l.debit_amount for l in lines)
        tot_cr = sum(l.credit_amount for l in lines)
        if tot_dr == tot_cr and len(lines) >= 2:
            je_payload = gl_schemas.JournalEntryCreate(
                institution_id=asset.institution_id,
                branch_id=asset.branch_id,
                entry_date=payload.disposal_date,
                description=f"Disposal of Asset {asset.asset_number} - {asset.name}",
                currency_code=asset.currency_code,
                created_by=user_id,
                auto_post=True,
                lines=lines
            )
            created_je = gl_services.create_journal_entry(gl_db, je_payload)
            asset.disposal_journal_entry_id = created_je.id

    # Update asset status
    asset.status_code = "DISPOSED"
    asset.disposal_date = payload.disposal_date
    asset.disposal_proceeds = proceeds
    asset.disposal_notes = payload.disposal_notes
    asset.current_book_value = Decimal("0")
    asset.updated_at = datetime.utcnow()

    db.commit()
    db.refresh(asset)

    out = schemas.AssetOut.model_validate(asset)
    if asset.category:
        out.category_name = asset.category.name
    return out


# ── Analytics & Dashboard Summary ──

def get_assets_summary(db: Session, institution_id: uuid.UUID) -> schemas.AssetsSummaryOut:
    assets = db.query(models.Asset).filter(models.Asset.institution_id == institution_id).all()

    total_count = len(assets)
    active_count = sum(1 for a in assets if a.status_code == "ACTIVE")
    fully_dep_count = sum(1 for a in assets if a.status_code == "FULLY_DEPRECIATED")
    disposed_count = sum(1 for a in assets if a.status_code == "DISPOSED")

    total_cost = sum(Decimal(str(a.acquisition_cost)) for a in assets if a.status_code != "DISPOSED")
    total_acc_dep = sum(Decimal(str(a.accumulated_depreciation)) for a in assets if a.status_code != "DISPOSED")
    total_nbv = sum(Decimal(str(a.current_book_value)) for a in assets if a.status_code != "DISPOSED")

    # Current month's total depreciation across active assets
    current_month_dep = Decimal("0")
    for a in assets:
        if a.status_code == "ACTIVE" and a.current_book_value > a.salvage_value:
            cost = Decimal(str(a.acquisition_cost))
            salvage = Decimal(str(a.salvage_value))
            months = max(1, a.useful_life_months)
            m_dep = round((cost - salvage) / Decimal(months), 2)
            max_m = max(Decimal("0"), Decimal(str(a.current_book_value)) - salvage)
            current_month_dep += min(m_dep, max_m)

    # Breakdown by Category
    cats = db.query(models.AssetCategory).filter(models.AssetCategory.institution_id == institution_id).all()
    cat_summaries = []
    for c in cats:
        cat_assets = [a for a in assets if a.category_id == c.id and a.status_code != "DISPOSED"]
        c_cost = sum(Decimal(str(a.acquisition_cost)) for a in cat_assets)
        c_acc = sum(Decimal(str(a.accumulated_depreciation)) for a in cat_assets)
        c_nbv = sum(Decimal(str(a.current_book_value)) for a in cat_assets)
        cat_summaries.append(schemas.CategorySummary(
            category_id=c.id,
            category_name=c.name,
            category_code=c.code,
            count=len(cat_assets),
            total_cost=c_cost,
            total_accumulated_depreciation=c_acc,
            total_net_book_value=c_nbv
        ))

    return schemas.AssetsSummaryOut(
        total_assets_count=total_count,
        active_assets_count=active_count,
        fully_depreciated_count=fully_dep_count,
        disposed_count=disposed_count,
        total_acquisition_cost=total_cost,
        total_accumulated_depreciation=total_acc_dep,
        total_net_book_value=total_nbv,
        current_month_depreciation=current_month_dep,
        currency_code="RWF",
        categories_summary=cat_summaries
    )
