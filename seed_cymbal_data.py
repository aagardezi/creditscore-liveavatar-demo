# seed_cymbal_data.py
import os
import sys
from google.cloud import datastore

def seed_database(project_id, database_id):
    # Initialize the Datastore Client targeting project and specific database
    client = datastore.Client(project=project_id, database=database_id)
    
    # Define the Entity Key under kind "UserCreditInfo" for "test_user"
    key = client.key("UserCreditInfo", "test_user")
    
    # Create/Update the entity
    user_profile = datastore.Entity(key=key)
    user_profile.update({
        "name": "Marcus Vance",
        "credit_score": 785,
        "rating": "Excellent",
        "next_update_date": "2026-06-15",
        "late_payments": 0,
        "credit_utilization": 14,
        "total_balance": 12450,
        "credit_limit": 88000,
        "credit_age_months": 64,
        "hard_inquiries": 1,
        "alerts": [
            "New credit account opened (Neutral impact) - 2026-05-15",
            "Hard inquiry recorded (Low impact) - 2026-05-20"
        ]
    })
    
    # Commit the write
    client.put(user_profile)
    print(f"Successfully populated 'test_user' credit profile in database '{database_id}'!")

if __name__ == "__main__":
    project_id = os.environ.get("GCP_PROJECT_ID", "genaillentsearch")
    database_id = os.environ.get("DATABASE_ID", "cymbalcredit")
    if not project_id:
        print("Error: GCP_PROJECT_ID environment variable is not set.", file=sys.stderr)
        sys.exit(1)
    seed_database(project_id, database_id)
