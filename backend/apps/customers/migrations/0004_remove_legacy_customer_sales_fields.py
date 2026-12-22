from django.db import migrations


class Migration(migrations.Migration):
    dependencies = [
        ("customers", "0003_customercontact_remove_customer_customer_phone_idx_and_more"),
        ("sales", "0004_marketingcampaign_team_alter_interaction_options_and_more"),
    ]

    operations = [
        migrations.RemoveField(model_name="customer", name="assigned_to"),
        migrations.RemoveField(model_name="customer", name="lead_source"),
        migrations.RemoveField(model_name="customer", name="normalized_phone"),
        migrations.RemoveField(model_name="customer", name="phone_number"),
        migrations.RemoveField(model_name="customer", name="pipeline_stage"),
    ]
