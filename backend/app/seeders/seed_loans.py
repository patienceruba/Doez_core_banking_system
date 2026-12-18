"""
Doez CBS Loans & Products Initial Seeder
Provisions standard core banking loan products and initial active loans for demo & testing.
"""
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Dict, Any, Optional

from sqlalchemy.orm import Session
from sqlalchemy import text

from app.database import LoansSessionLocal

from app.institution.models import Institution, Branch, User, Employee
from app.client.models import Client
from app.client.services import ClientService
from app.account.models import Account, AccountHolder
from app.gl.models import ChartOfAccount
from app.loans.models import (
    LoanProduct,
    LoanApplication,
    LoanApproval,
    Loan,
    LoanDisbursement,
    LoanPaymentSchedule,
    LoanScheduleLine,
)
from app.loans.services import generate_amortization_schedule, normalize_repayment_frequency


def seed_loans_and_products(db: Session, loans_db: Optional[Session] = None) -> Dict[str, Any]:
    """
    Ensure the primary institution has standard loan products and populated active loans.
    """
    if loans_db is not None:
        return _seed_loans_with_dbs(db, loans_db)
    with LoansSessionLocal() as ldb:
        return _seed_loans_with_dbs(db, ldb)


def _seed_loans_with_dbs(db: Session, ldb: Session) -> Dict[str, Any]:
    primary_inst = (
        db.query(Institution)
        .order_by(
            text("CASE WHEN name ILIKE '%doez%' THEN 0 ELSE 1 END"),
            Institution.created_at.asc()
        )
        .first()
    )
    if not primary_inst:
        return {"products_created": 0, "loans_created": 0, "message": "No institution found"}

    inst_id = primary_inst.id
    currency = primary_inst.currency_code or "RWF"

    # 1. Consolidate any orphaned loan products/applications/loans to primary institution
    ldb.query(LoanProduct).filter(
        (LoanProduct.institution_id.is_(None)) | (LoanProduct.institution_id != inst_id)
    ).update({LoanProduct.institution_id: inst_id}, synchronize_session=False)

    ldb.query(LoanApplication).filter(
        (LoanApplication.institution_id.is_(None)) | (LoanApplication.institution_id != inst_id)
    ).update({LoanApplication.institution_id: inst_id}, synchronize_session=False)

    ldb.query(Loan).filter(
        (Loan.institution_id.is_(None)) | (Loan.institution_id != inst_id)
    ).update({Loan.institution_id: inst_id}, synchronize_session=False)
    ldb.commit()

    # 2. Resolve GL Accounts for Loans mapping
    portfolio_gl = (
        db.query(ChartOfAccount)
        .filter(
            ChartOfAccount.institution_id == inst_id,
            ChartOfAccount.code.in_(["1100-0001", "1100", "1110", "1120"])
        )
        .first()
    )
    interest_gl = (
        db.query(ChartOfAccount)
        .filter(
            ChartOfAccount.institution_id == inst_id,
            ChartOfAccount.code.in_(["4000-0001", "4000", "4100", "4010"])
        )
        .first()
    )
    funding_gl = (
        db.query(ChartOfAccount)
        .filter(
            ChartOfAccount.institution_id == inst_id,
            ChartOfAccount.code.in_(["1000-0001", "1000", "1010", "1020"])
        )
        .first()
    )

    p_gl_id = portfolio_gl.id if portfolio_gl else None
    i_gl_id = interest_gl.id if interest_gl else None
    f_gl_id = funding_gl.id if funding_gl else None

    # 3. Seed Standard Loan Products if missing
    standard_products = [
        {
            "code": "LP-SME-001",
            "name": "SME Commercial & Working Capital Loan",
            "description": "Medium-term working capital and asset financing for small and medium enterprises.",
            "currency_code": currency,
            "interest_method_code": "DECLINING_BALANCE",
            "interest_rate": Decimal("14.500000"),
            "penalty_rate": Decimal("2.000000"),
            "min_amount": Decimal("500000.0000"),
            "max_amount": Decimal("50000000.0000"),
            "min_term_months": 6,
            "max_term_months": 36,
            "grace_period_months": 1,
            "repayment_frequency_code": "MTH",
            "requires_collateral": True,
            "requires_guarantor": False,
        },
        {
            "code": "LP-SALARY-001",
            "name": "Personal Salary Advance & Consumer Loan",
            "description": "Short to medium term personal financing with direct payroll salary checkoff.",
            "currency_code": currency,
            "interest_method_code": "AMORTIZED",
            "interest_rate": Decimal("16.000000"),
            "penalty_rate": Decimal("3.000000"),
            "min_amount": Decimal("100000.0000"),
            "max_amount": Decimal("10000000.0000"),
            "min_term_months": 1,
            "max_term_months": 24,
            "grace_period_months": 0,
            "repayment_frequency_code": "MTH",
            "requires_collateral": False,
            "requires_guarantor": True,
        },
        {
            "code": "LP-AGRI-001",
            "name": "Agribusiness & Seasonal Farming Loan",
            "description": "Tailored agricultural loan aligned with harvest cycles and seasonal cash flows.",
            "currency_code": currency,
            "interest_method_code": "DECLINING_BALANCE",
            "interest_rate": Decimal("12.000000"),
            "penalty_rate": Decimal("1.500000"),
            "min_amount": Decimal("250000.0000"),
            "max_amount": Decimal("20000000.0000"),
            "min_term_months": 3,
            "max_term_months": 18,
            "grace_period_months": 2,
            "repayment_frequency_code": "MTH",
            "requires_collateral": True,
            "requires_guarantor": True,
        },
        {
            "code": "LP-EMERGENCY-001",
            "name": "Quick Micro-Credit Emergency Loan",
            "description": "Rapid turnaround micro-loan for immediate liquidity and unexpected operational expenses.",
            "currency_code": currency,
            "interest_method_code": "FLAT",
            "interest_rate": Decimal("18.000000"),
            "penalty_rate": Decimal("4.000000"),
            "min_amount": Decimal("50000.0000"),
            "max_amount": Decimal("2000000.0000"),
            "min_term_months": 1,
            "max_term_months": 6,
            "grace_period_months": 0,
            "repayment_frequency_code": "MTH",
            "requires_collateral": False,
            "requires_guarantor": False,
        },
        {
            "code": "LP-DAILY-001",
            "name": "Daily Accrued Interest Working Capital Loan",
            "description": "Commercial loan with daily interest accrual on exact calendar days (Actual/365).",
            "currency_code": currency,
            "interest_method_code": "DAILY_INTEREST_ACCRUAL",
            "interest_rate": Decimal("15.000000"),
            "penalty_rate": Decimal("2.500000"),
            "min_amount": Decimal("200000.0000"),
            "max_amount": Decimal("30000000.0000"),
            "min_term_months": 3,
            "max_term_months": 36,
            "grace_period_months": 0,
            "repayment_frequency_code": "MTH",
            "requires_collateral": True,
            "requires_guarantor": False,
        },
        {
            "code": "LP-DEG-DAILY-001",
            "name": "Degressive Variable Daily Accrued Interest Business Loan",
            "description": "Hybrid loan product combining regulatory degressive variable principal amortization with Actual/365 daily interest accrual.",
            "currency_code": currency,
            "interest_method_code": "DEGRESSIVE_VARIABLE_DAILY_ACCRUAL",
            "interest_rate": Decimal("14.000000"),
            "penalty_rate": Decimal("2.000000"),
            "min_amount": Decimal("500000.0000"),
            "max_amount": Decimal("50000000.0000"),
            "min_term_months": 6,
            "max_term_months": 48,
            "grace_period_months": 0,
            "repayment_frequency_code": "MTH",
            "requires_collateral": True,
            "requires_guarantor": False,
        },
    ]

    products_created = 0
    for p_def in standard_products:
        existing = (
            ldb.query(LoanProduct)
            .filter(
                LoanProduct.institution_id == inst_id,
                LoanProduct.code == p_def["code"]
            )
            .first()
        )
        if not existing:
            new_prod = LoanProduct(
                institution_id=inst_id,
                portfolio_gl_account_id=p_gl_id,
                interest_income_gl_account_id=i_gl_id,
                funding_gl_account_id=f_gl_id,
                is_active=True,
                **p_def
            )
            ldb.add(new_prod)
            products_created += 1
        else:
            # Ensure GL accounts and active status are set
            if not existing.portfolio_gl_account_id and p_gl_id:
                existing.portfolio_gl_account_id = p_gl_id
            if not existing.interest_income_gl_account_id and i_gl_id:
                existing.interest_income_gl_account_id = i_gl_id
            if not existing.funding_gl_account_id and f_gl_id:
                existing.funding_gl_account_id = f_gl_id
            existing.is_active = True

    ldb.commit()

    # 4. Check existing loans
    loans_count = ldb.query(Loan).filter(Loan.institution_id == inst_id).count()
    loans_created = 0

    if loans_count == 0:
        # Fetch clients, products, branches, and admin user to book representative sample loans
        available_products = ldb.query(LoanProduct).filter(LoanProduct.institution_id == inst_id, LoanProduct.is_active == True).all()
        branch = db.query(Branch).filter(Branch.institution_id == inst_id).first()

        # Guarantee admin user exists
        admin_user = (
            db.query(User).filter(User.institution_id == inst_id, (User.is_admin == True) | (User.username.ilike("%admin%"))).first()
            or db.query(User).filter(User.institution_id == inst_id).first()
            or db.query(User).first()
        )
        if not admin_user:
            from app.auth.core import hash_password
            admin_user = User(
                institution_id=inst_id,
                username="system_admin",
                email="admin@doez.bank",
                password_hash=hash_password("Admin@123"),
                is_active=True,
                is_admin=True,
            )
            db.add(admin_user)
            db.commit()

        # Guarantee clients exist
        clients = db.query(Client).filter(Client.institution_id == inst_id).limit(10).all()
        if not clients:
            all_clients = db.query(Client).limit(10).all()
            if all_clients:
                for c in all_clients:
                    c.institution_id = inst_id
                db.commit()
                clients = all_clients
            else:
                demo_clients = [
                    {"f_name": "Jean", "l_name": "Mugisha", "phone": "+250788111222", "email": "jean.m@example.com", "client_number": "CLI-10001"},
                    {"f_name": "Clarisse", "l_name": "Uwase", "phone": "+250788222333", "email": "clarisse.u@example.com", "client_number": "CLI-10002"},
                    {"f_name": "Emmanuel", "l_name": "Habimana", "phone": "+250788333444", "email": "emmanuel.h@example.com", "client_number": "CLI-10003"},
                    {"f_name": "Alice", "l_name": "Mutoni", "phone": "+250788444555", "email": "alice.m@example.com", "client_number": "CLI-10004"},
                    {"f_name": "Patrick", "l_name": "Nshimiyimana", "phone": "+250788555666", "email": "patrick.n@example.com", "client_number": "CLI-10005"},
                ]
                for dc in demo_clients:
                    new_c = Client(
                        institution_id=inst_id,
                        branch_id=branch.id if branch else None,
                        client_type_code="INDIVIDUAL",
                        client_number=dc["client_number"],
                        f_name=dc["f_name"],
                        l_name=dc["l_name"],
                        phone=dc["phone"],
                        email=dc["email"],
                        status_code="0",
                        kyc_status_code="VERIFIED",
                    )
                    db.add(new_c)
                db.commit()
                clients = db.query(Client).filter(Client.institution_id == inst_id).all()

        if available_products and clients and admin_user:
            sample_loan_specs = [
                {
                    "amount": Decimal("5000000.0000"),
                    "term": 12,
                    "prod_idx": 0,  # SME
                    "purpose": "Inventory purchase and working capital expansion for commercial retail operations.",
                    "disbursed_days_ago": 60,
                    "paid_installments": 2,
                },
                {
                    "amount": Decimal("1500000.0000"),
                    "term": 6,
                    "prod_idx": 1,  # Salary
                    "purpose": "School fees and household emergency repairs.",
                    "disbursed_days_ago": 45,
                    "paid_installments": 1,
                },
                {
                    "amount": Decimal("3200000.0000"),
                    "term": 18,
                    "prod_idx": 2,  # Agri
                    "purpose": "Fertilizer, seed purchase, and seasonal tractor hire for coffee plantation.",
                    "disbursed_days_ago": 90,
                    "paid_installments": 3,
                },
                {
                    "amount": Decimal("800000.0000"),
                    "term": 4,
                    "prod_idx": 3,  # Emergency
                    "purpose": "Urgent medical bills and pharmacy supply restocking.",
                    "disbursed_days_ago": 20,
                    "paid_installments": 0,
                },
                {
                    "amount": Decimal("8500000.0000"),
                    "term": 24,
                    "prod_idx": 0,  # SME
                    "purpose": "Commercial bakery equipment acquisition and solar backup generator.",
                    "disbursed_days_ago": 30,
                    "paid_installments": 1,
                },
            ]

            today = date.today()

            for i, spec in enumerate(sample_loan_specs):
                client = clients[i % len(clients)]
                prod = available_products[spec["prod_idx"] % len(available_products)]

                # Ensure client has primary CASA account for disbursement
                disb_acc = ClientService.ensure_primary_current_account(db, client)
                disb_acc_id = disb_acc.id if disb_acc else None

                # Create Loan Application
                app_num = f"LA-SEED-{uuid.uuid4().hex[:6].upper()}"
                app = LoanApplication(
                    institution_id=inst_id,
                    branch_id=branch.id if branch else None,
                    client_id=client.id,
                    loan_product_id=prod.id,
                    application_number=app_num,
                    requested_amount=spec["amount"],
                    requested_term_months=spec["term"],
                    requested_rate=prod.interest_rate,
                    purpose=spec["purpose"],
                    status_code="APPROVED",
                    created_by=admin_user.id,
                    loan_officer_id=admin_user.id
                )
                ldb.add(app)
                ldb.flush()

                # Record approval
                approval = LoanApproval(
                    loan_application_id=app.id,
                    approver_id=admin_user.id,
                    step_order=1,
                    decision_code="APPROVED",
                    comments="Seeded automated credit committee approval based on verified profile.",
                    decided_at=datetime.utcnow() - timedelta(days=spec["disbursed_days_ago"] + 2)
                )
                ldb.add(approval)
                ldb.flush()

                # Book Loan
                disb_date = today - timedelta(days=spec["disbursed_days_ago"])
                maturity_date = disb_date + timedelta(days=spec["term"] * 30)
                loan_num = f"LN-{uuid.uuid4().hex[:8].upper()}"

                loan = Loan(
                    institution_id=inst_id,
                    branch_id=branch.id if branch else None,
                    client_id=client.id,
                    loan_product_id=prod.id,
                    loan_application_id=app.id,
                    disbursement_account_id=disb_acc_id,
                    loan_number=loan_num,
                    currency_code=currency,
                    principal_amount=spec["amount"],
                    interest_rate=prod.interest_rate,
                    interest_method_code=prod.interest_method_code,
                    term_months=spec["term"],
                    repayment_frequency_code=normalize_repayment_frequency(prod.repayment_frequency_code),
                    status_code="ACTIVE",
                    disbursement_date=disb_date,
                    maturity_date=maturity_date,
                    outstanding_principal=spec["amount"],
                    outstanding_interest=Decimal("0.0000"),
                    total_principal_paid=Decimal("0.0000"),
                    total_interest_paid=Decimal("0.0000"),
                    total_fees_paid=Decimal("0.0000"),
                    total_penalty_paid=Decimal("0.0000"),
                    days_past_due=0,
                    created_by=admin_user.id,
                    loan_officer_id=admin_user.id
                )
                ldb.add(loan)
                ldb.flush()

                # Generate amortization schedule
                schedule = generate_amortization_schedule(
                    ldb,
                    loan_id=loan.id,
                    principal=spec["amount"],
                    annual_rate=prod.interest_rate,
                    term_months=spec["term"],
                    start_date=disb_date,
                    interest_method=prod.interest_method_code,
                    repayment_frequency=loan.repayment_frequency_code
                )

                # Record disbursement entry
                disb_entry = LoanDisbursement(
                    loan_id=loan.id,
                    amount=spec["amount"],
                    disbursed_at=datetime.combine(disb_date, datetime.min.time()),
                    disbursed_by=admin_user.id,
                    disbursement_account_id=disb_acc_id,
                    source_gl_account_id=f_gl_id,
                    notes=f"Initial loan disbursement credited to client account."
                )
                ldb.add(disb_entry)

                # Simulate paid installments if requested
                if spec["paid_installments"] > 0:
                    lines = (
                        ldb.query(LoanScheduleLine)
                        .filter(LoanScheduleLine.loan_payment_schedule_id == schedule.id)
                        .order_by(LoanScheduleLine.installment_number.asc())
                        .limit(spec["paid_installments"])
                        .all()
                    )
                    tot_p_paid = Decimal("0")
                    tot_i_paid = Decimal("0")
                    for line in lines:
                        line.principal_paid = line.principal_due
                        line.interest_paid = line.interest_due
                        line.status_code = "PAID"
                        line.paid_at = datetime.combine(line.due_date, datetime.min.time())
                        tot_p_paid += line.principal_due
                        tot_i_paid += line.interest_due

                    loan.total_principal_paid = tot_p_paid
                    loan.total_interest_paid = tot_i_paid
                    loan.outstanding_principal = max(Decimal("0"), spec["amount"] - tot_p_paid)

                loans_created += 1

            ldb.commit()

    return {
        "institution_id": str(inst_id),
        "products_created": products_created,
        "loans_created": loans_created,
        "total_active_loans": ldb.query(Loan).filter(Loan.institution_id == inst_id).count()
    }
