from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("customers", "0005_customercontact_customer_primary_contact_type_uniq"),
    ]

    operations = [
        migrations.RemoveField(
            model_name="customer",
            name="organization_name",
        ),
        migrations.RemoveField(
            model_name="customer",
            name="kind",
        ),
    ]
