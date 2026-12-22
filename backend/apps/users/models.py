from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    class Role(models.TextChoices):
        ADMIN = "ADMIN", "Administrator"
        MANAGER = "MANAGER", "Sales Manager"
        SALES_REP = "SALES_REP", "Sales Representative"

    email = models.EmailField(unique=True)

    phone_number = models.CharField(
        max_length=15,
        blank=True,
    )

    role = models.CharField(
        max_length=20,
        choices=Role.choices,
        default=Role.SALES_REP,
    )

    def __str__(self):
        return f"{self.get_full_name() or self.username} ({self.role})"
