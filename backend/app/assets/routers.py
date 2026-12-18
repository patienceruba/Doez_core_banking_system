import uuid
from datetime import date
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.database import get_db, get_assets_db
from app.auth.core import get_current_active_user
from app.institution.models import User
from app.assets import schemas, services

router = APIRouter(prefix="/assets", tags=["Fixed Assets & Depreciation"], dependencies=[Depends(get_current_active_user)])


# ==================== ASSET CATEGORIES ====================

@router.get("/categories", response_model=List[schemas.AssetCategoryOut])
def list_categories(
    institution_id: uuid.UUID = Query(...),
    is_active: Optional[bool] = Query(None),
    assets_db: Session = Depends(get_assets_db),
    cbs_db: Session = Depends(get_db),
):
    """List all asset categories and their configured GL mappings."""
    return services.list_categories(assets_db, institution_id, is_active=is_active, cbs_db=cbs_db)


@router.post("/categories", response_model=schemas.AssetCategoryOut, status_code=status.HTTP_201_CREATED)
def create_category(
    payload: schemas.AssetCategoryCreate,
    assets_db: Session = Depends(get_assets_db),
    cbs_db: Session = Depends(get_db),
):
    """Create a new asset category with default useful life and GL mappings."""
    cat = services.create_category(assets_db, payload)
    cats = services.list_categories(assets_db, cat.institution_id, is_active=None, cbs_db=cbs_db)
    return next((c for c in cats if c.id == cat.id), cats[0])


@router.patch("/categories/{category_id}", response_model=schemas.AssetCategoryOut)
def update_category(
    category_id: uuid.UUID,
    payload: schemas.AssetCategoryUpdate,
    assets_db: Session = Depends(get_assets_db),
    cbs_db: Session = Depends(get_db),
):
    """Update asset category parameters or GL accounts."""
    cat = services.update_category(assets_db, category_id, payload)
    cats = services.list_categories(assets_db, cat.institution_id, is_active=None, cbs_db=cbs_db)
    return next((c for c in cats if c.id == cat.id), schemas.AssetCategoryOut.model_validate(cat))


@router.post("/categories/seed-defaults", response_model=List[schemas.AssetCategoryOut])
def seed_default_categories(
    institution_id: uuid.UUID = Query(...),
    assets_db: Session = Depends(get_assets_db),
    cbs_db: Session = Depends(get_db),
):
    """Auto-provision standard IFRS asset categories mapped to standard CBS Chart of Accounts."""
    services.seed_default_categories(assets_db, institution_id, cbs_db=cbs_db)
    return services.list_categories(assets_db, institution_id, cbs_db=cbs_db)


# ==================== ASSET REGISTER ====================

@router.get("", response_model=List[schemas.AssetOut])
def list_assets(
    institution_id: uuid.UUID = Query(...),
    category_id: Optional[uuid.UUID] = Query(None),
    branch_id: Optional[uuid.UUID] = Query(None),
    status_code: Optional[str] = Query(None, description="ACTIVE, FULLY_DEPRECIATED, DISPOSED, DRAFT"),
    search: Optional[str] = Query(None, description="Search by name, asset tag, serial number, or custodian"),
    assets_db: Session = Depends(get_assets_db),
    cbs_db: Session = Depends(get_db),
):
    """Query fixed assets register with filtering."""
    return services.list_assets(
        assets_db,
        institution_id=institution_id,
        category_id=category_id,
        branch_id=branch_id,
        status_code=status_code,
        search=search,
        cbs_db=cbs_db,
    )


@router.post("", response_model=schemas.AssetOut, status_code=status.HTTP_201_CREATED)
def create_asset(
    payload: schemas.AssetCreate,
    current_user: User = Depends(get_current_active_user),
    assets_db: Session = Depends(get_assets_db),
    cbs_db: Session = Depends(get_db),
):
    """Register a new fixed asset into the CBS."""
    asset = services.create_asset(assets_db, payload, user_id=current_user.id)
    return services.list_assets(assets_db, asset.institution_id, search=asset.asset_number, cbs_db=cbs_db)[0]


@router.get("/summary", response_model=schemas.AssetsSummaryOut)
def get_assets_summary(
    institution_id: uuid.UUID = Query(...),
    assets_db: Session = Depends(get_assets_db),
):
    """Retrieve high-level asset metrics, total NBV, accumulated depreciation, and category summaries."""
    return services.get_assets_summary(assets_db, institution_id)


@router.get("/{asset_id}", response_model=schemas.AssetDetailOut)
def get_asset_detail(
    asset_id: uuid.UUID,
    assets_db: Session = Depends(get_assets_db),
    cbs_db: Session = Depends(get_db),
):
    """Get full asset record, historical depreciation entries, and full monthly forecast schedule."""
    return services.get_asset_detail(assets_db, asset_id, cbs_db=cbs_db)


@router.patch("/{asset_id}", response_model=schemas.AssetOut)
def update_asset(
    asset_id: uuid.UUID,
    payload: schemas.AssetUpdate,
    assets_db: Session = Depends(get_assets_db),
    cbs_db: Session = Depends(get_db),
):
    """Update asset specifications or GL assignments."""
    asset = services.update_asset(assets_db, asset_id, payload)
    return services.list_assets(assets_db, asset.institution_id, search=asset.asset_number, cbs_db=cbs_db)[0]


@router.post("/{asset_id}/dispose", response_model=schemas.AssetOut)
def dispose_asset(
    asset_id: uuid.UUID,
    payload: schemas.AssetDisposeRequest,
    current_user: User = Depends(get_current_active_user),
    assets_db: Session = Depends(get_assets_db),
    cbs_db: Session = Depends(get_db),
):
    """
    Retire or sell an asset. Calculates Gain/Loss on disposal and automatically posts
    the corresponding journal entry into the General Ledger.
    """
    return services.dispose_asset(assets_db, asset_id, payload, user_id=current_user.id, cbs_db=cbs_db)


# ==================== DEPRECIATION RUNS & GL POSTING ====================

@router.post("/depreciation/run", response_model=schemas.DepreciationRunOut, status_code=status.HTTP_201_CREATED)
def execute_depreciation_run(
    payload: schemas.DepreciationRunRequest,
    current_user: User = Depends(get_current_active_user),
    assets_db: Session = Depends(get_assets_db),
    cbs_db: Session = Depends(get_db),
):
    """
    Execute monthly depreciation run across all eligible assets and automatically
    post the balanced journal entry to the General Ledger:
      DR Depreciation Expense (5420/5410)
      CR Accumulated Depreciation Allowance (1590)
    """
    return services.run_depreciation(
        assets_db,
        institution_id=payload.institution_id,
        period_date=payload.period_date,
        notes=payload.notes,
        user_id=current_user.id,
        cbs_db=cbs_db,
    )


@router.get("/depreciation/runs", response_model=List[schemas.DepreciationRunOut])
def list_depreciation_runs(
    institution_id: uuid.UUID = Query(...),
    assets_db: Session = Depends(get_assets_db),
    cbs_db: Session = Depends(get_db),
):
    """Audit log of all executed periodic depreciation runs with their associated GL Journal references."""
    return services.list_depreciation_runs(assets_db, institution_id, cbs_db=cbs_db)
