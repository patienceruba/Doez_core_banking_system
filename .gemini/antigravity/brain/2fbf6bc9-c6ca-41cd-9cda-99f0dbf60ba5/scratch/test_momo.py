import sys
sys.path.insert(0, 'backend')

import app.gl.models
import app.fees.models
import app.loans.models
import app.institution.models
import app.account.models
import app.transactions.models

from app.database import SessionLocal
from app.momo.database import MomoSessionLocal
from app.momo import services, schemas
from app.account.models import Account, AccountBalance

cbs_db = SessionLocal()
momo_db = MomoSessionLocal()

acc = cbs_db.query(Account).filter(
    Account.account_type_code.notin_(['LOAN']),
    Account.status_code.in_(['0', 'ACTIVE'])
).first()

bal = cbs_db.query(AccountBalance).filter(AccountBalance.account_id == acc.id).first()
print(f"Starting test with Account: {acc.account_number}, Available Balance: {bal.available_balance} {acc.currency_code}")

# 1. Test PULL FIRST (Deposit / Collection from MoMo phone to CBS account)
pull_req = schemas.MomoPullRequest(
    account_id=acc.id,
    phone_number="0788123456",
    amount=100,
    currency="EUR",
    payer_message="CBS Deposit Test",
    payee_note="DOEZ CBS MoMo Pull"
)
pull_res = services.initiate_pull_collection(cbs_db=cbs_db, momo_db=momo_db, payload=pull_req)
print(f"✅ Pull Successful! Ref: {pull_res.reference_id}, Status: {pull_res.status}, MTN FinTxId: {pull_res.financial_transaction_id}, CBS Txn: {pull_res.cbs_transaction_id}")

cbs_db.refresh(bal)
print(f"Post-Pull Available Balance: {bal.available_balance} {acc.currency_code}")

# 2. Test PUSH (Transfer / Cash Out from CBS account to MoMo phone)
push_req = schemas.MomoPushRequest(
    account_id=acc.id,
    phone_number="0788123456",
    amount=40,
    currency="EUR",
    payer_message="CBS Withdrawal Test",
    payee_note="DOEZ CBS MoMo Push"
)
push_res = services.initiate_push_transfer(cbs_db=cbs_db, momo_db=momo_db, payload=push_req)
print(f"✅ Push Successful! Ref: {push_res.reference_id}, Status: {push_res.status}, MTN FinTxId: {push_res.financial_transaction_id}, CBS Txn: {push_res.cbs_transaction_id}")

cbs_db.refresh(bal)
print(f"Post-Push Available Balance: {bal.available_balance} {acc.currency_code}")

# 3. Check Summary
summary = services.get_momo_kpi_summary(momo_db)
print("📊 Summary in doez_momo_db:", summary.model_dump())

cbs_db.close()
momo_db.close()
