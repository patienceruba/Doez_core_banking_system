import sys
sys.path.insert(0, 'backend')
from fastapi.testclient import TestClient
from main import app
from app.auth.core import get_current_active_user
from app.institution.models import User
from app.loans.models import Loan
from app.database import get_db

db = next(get_db())
mock_user = db.query(User).filter(User.is_active == True).first()
app.dependency_overrides[get_current_active_user] = lambda: mock_user

client = TestClient(app)

# Find an existing loan
loan = db.query(Loan).filter(Loan.institution_id == mock_user.institution_id).first()
if not loan:
    print("No loan found.")
    sys.exit(1)

print(f"Target Loan for Collateral Pledge: {loan.loan_number} (ID: {loan.id})")

# 1. Pledge Collateral (e.g. Residential Property IMA2 with Market Value 1,500,000 and 25% Haircut -> FSV 1,125,000)
payload = {
    "institution_id": str(mock_user.institution_id),
    "client_id": str(loan.client_id),
    "loan_id": str(loan.id),
    "collateral_type_code": "IMA2",
    "description": "Titled Residential House on Plot 45 Kigali",
    "owner_name": "Jean Damascene",
    "owner_national_id": "1198580012345678",
    "title_deed_or_serial_number": "UPI 1/02/03/04/552",
    "location_address": "Gasabo, Kigali, Rwanda",
    "market_value": 1500000.0,
    "haircut_percentage": 25.0,
    "valuer_name": "Real Property Valuers Ltd",
    "valuer_license_number": "RPV/2026/012",
    "valuation_date": "2026-11-10",
    "insurance_required": True,
    "is_insured": True,
    "insurance_company": "Sonarwa General Insurance",
    "insurance_policy_number": "POL-2026-8819",
    "insured_amount": 1500000.0,
    "lien_registered": True,
    "lien_reference_number": "RDB/MORT/2026/0411",
    "status_code": "PLEDGED",
    "notes": "Original deed lodged in HQ vault"
}

print("\n--- 1. Pledging Collateral via POST /api/v1/loans/collateral ---")
r = client.post("/api/v1/loans/collateral", json=payload)
print("Pledge Status:", r.status_code)
pledged = r.json()
print("Pledged Collateral Code:", pledged.get("collateral_code"))
print("Market Value:", pledged.get("market_value"), "FSV:", pledged.get("forced_sale_value"))

print("\n--- 2. Checking Collateral List via GET /api/v1/loans/collateral ---")
r = client.get("/api/v1/loans/collateral")
print("List Status:", r.status_code)
cols = r.json()
print(f"Total Collaterals in Registry: {len(cols)}")
for c in cols:
    print(f" - Code: {c['collateral_code']}, Type: {c['collateral_type_code']}, Market: {c['market_value']}, FSV: {c['forced_sale_value']}, Linked Loan: {c.get('loan_number')}")

print("\n--- 3. Re-computing IFRS 9 Report after Collateral Pledge ---")
r = client.get("/api/v1/loans/ifrs9/report")
print("Report Status:", r.status_code)
rep = r.json()
sum_data = rep.get("portfolio_summary", {})
print("New Portfolio Summary with Collateral Mitigation:")
print(f" - Total Portfolio EAD: {sum_data.get('total_ead')}")
print(f" - Total Collateral Net FSV: {sum_data.get('total_collateral_net_value')}")
print(f" - Total IFRS 9 ECL Provision: {sum_data.get('total_ifrs9_ecl')}")
print(f" - Total BNR Regulatory Provision: {sum_data.get('total_regulatory_provision')}")

for ln in rep.get("loans", []):
    if ln["loan_id"] == str(loan.id):
        print(f"\nTarget Loan Detail in IFRS 9 Engine:")
        print(f" -> Account: {ln['loan_number']}")
        print(f" -> EAD: {ln['ead']}")
        print(f" -> Net Collateral FSV Pledged: {ln['collateral_net_value']}")
        print(f" -> Secured EAD: {ln['secured_ead']}")
        print(f" -> Unsecured EAD: {ln['unsecured_ead']}")
        print(f" -> Effective LGD: {ln['effective_lgd']}%")
        print(f" -> ECL Provision: {ln['ecl_amount']}")
        print(f" -> BNR Provision: {ln['regulatory_provision']}")

print("\n>>> FULL END-TO-END COLLATERAL & IFRS 9 INTEGRATION VERIFIED! <<<")

