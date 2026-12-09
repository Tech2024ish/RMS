import re

from rest_framework import serializers

from .models import ContactMessage

_PHONE = re.compile(r"^\+?[\d\s()-]{7,}$")


class ContactMessageCreateSerializer(serializers.ModelSerializer):
    """What the public contact form may send; the limits match the form's (contact.js)."""

    class Meta:
        model = ContactMessage
        fields = ("name", "email", "phone", "topic", "subject", "message", "language")
        extra_kwargs = {"message": {"max_length": 2000}, "language": {"max_length": 8}}

    def validate_phone(self, value):
        value = value.strip()
        if value and not _PHONE.match(value):
            raise serializers.ValidationError("Enter a valid phone number.")
        return value

    def validate(self, attrs):
        for field in ("name", "subject", "message"):
            if field in attrs:
                attrs[field] = attrs[field].strip()
        if not attrs.get("name"):
            raise serializers.ValidationError({"name": "This field may not be blank."})
        if not attrs.get("message"):
            raise serializers.ValidationError({"message": "This field may not be blank."})
        return attrs


class ContactMessageSerializer(serializers.ModelSerializer):
    class Meta:
        model = ContactMessage
        fields = (
            "id",
            "name",
            "email",
            "phone",
            "topic",
            "subject",
            "message",
            "language",
            "status",
            "read_at",
            "created_at",
        )
        read_only_fields = fields


class ContactMessageUpdateSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=ContactMessage.Status.choices)
