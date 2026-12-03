"""Public wire contracts, independent of storage and internal identity tokens.

Schemas validate data; callers still authorize ownership, data and every release.
Only the currently implemented response slice is exported. No endpoint is added.
"""

import json
import math
import re
from datetime import datetime, timedelta
from enum import StrEnum
from typing import Literal
from uuid import UUID

from pydantic import ConfigDict, Field, field_validator, model_validator

from goodshowroom_ai.authorization import Contract
from goodshowroom_ai.execution import (
    MAX_JSON_DEPTH,
    MAX_JSON_NODES,
    MAX_MESSAGE_CHARACTERS,
    MAX_REQUEST_BYTES,
    MAX_WIRE_BYTES,
)
from goodshowroom_ai.responses import StructuredResponse
from goodshowroom_ai.storage.identities import UserRecord
from goodshowroom_ai.storage.models import utc_datetime
from goodshowroom_ai.storage.settings import SiteConfiguration

MAX_SAFE_INTEGER = 9_007_199_254_740_991
# Structural contract bounds; ingress/admission mechanics belong to TICKET-057.
_UUID = re.compile(r"^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$")
_DATETIME = re.compile(
    r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$"
)


class InvalidContract(ValueError):
    """Fixed public category. Never attach validation inputs or raw JSON."""


class ErrorCode(StrEnum):
    AUTHENTICATION_REQUIRED = "authentication_required"
    SESSION_EXPIRED = "session_expired"
    APPROVAL_REQUIRED = "approval_required"
    ACCESS_DENIED = "access_denied"
    NOT_FOUND = "not_found"
    METHOD_NOT_ALLOWED = "method_not_allowed"
    VERSION_CONFLICT = "version_conflict"
    IDEMPOTENCY_CONFLICT = "idempotency_conflict"
    REQUEST_IN_PROGRESS = "request_in_progress"
    POLICY_CHANGED = "policy_changed"
    TEMPORARY_UNAVAILABLE = "temporary_unavailable"
    PAYLOAD_TOO_LARGE = "payload_too_large"
    INVALID_REQUEST = "invalid_request"
    RATE_LIMITED = "rate_limited"
    MODEL_FAILURE = "model_failure"
    RESPONSE_INVALID = "response_invalid"
    SOURCE_UNAVAILABLE = "source_unavailable"
    AUTHORIZATION_UNAVAILABLE = "authorization_unavailable"
    PERSISTENCE_FAILED = "persistence_failed"
    CLEANUP_PENDING = "cleanup_pending"
    DEADLINE_EXCEEDED = "deadline_exceeded"
    INTERNAL_ERROR = "internal_error"


# One fixed catalog feeds backend error mapping and generated frontend validation.
ERROR_CATALOG = {
    ErrorCode.AUTHENTICATION_REQUIRED: (401, "Please sign in.", False),
    ErrorCode.SESSION_EXPIRED: (
        401,
        "Your session has expired. Please sign in.",
        False,
    ),
    ErrorCode.APPROVAL_REQUIRED: (403, "Administrator approval is required.", False),
    ErrorCode.ACCESS_DENIED: (
        403,
        "You do not have access to this information.",
        False,
    ),
    ErrorCode.NOT_FOUND: (404, "The requested resource is unavailable.", False),
    ErrorCode.METHOD_NOT_ALLOWED: (405, "This request method is not allowed.", False),
    ErrorCode.VERSION_CONFLICT: (
        409,
        "The resource changed. Reload before continuing.",
        False,
    ),
    ErrorCode.IDEMPOTENCY_CONFLICT: (
        409,
        "This request ID was used for a different request.",
        False,
    ),
    ErrorCode.REQUEST_IN_PROGRESS: (409, "This request is still in progress.", True),
    ErrorCode.POLICY_CHANGED: (
        409,
        "Your permissions changed. Reload before continuing.",
        False,
    ),
    ErrorCode.TEMPORARY_UNAVAILABLE: (
        410,
        "This temporary chat is unavailable. Start a new chat.",
        False,
    ),
    ErrorCode.PAYLOAD_TOO_LARGE: (413, "The request is too large.", False),
    ErrorCode.INVALID_REQUEST: (422, "The request is invalid.", False),
    ErrorCode.RATE_LIMITED: (
        429,
        "Too many requests. Please wait before continuing.",
        True,
    ),
    ErrorCode.MODEL_FAILURE: (502, "The answer could not be prepared.", False),
    ErrorCode.RESPONSE_INVALID: (502, "The answer could not be validated.", False),
    ErrorCode.SOURCE_UNAVAILABLE: (503, "The data source is unavailable.", False),
    ErrorCode.AUTHORIZATION_UNAVAILABLE: (503, "Access could not be verified.", False),
    ErrorCode.PERSISTENCE_FAILED: (
        503,
        "The save could not be confirmed. Check the request status.",
        False,
    ),
    ErrorCode.CLEANUP_PENDING: (503, "Cleanup is not complete.", True),
    ErrorCode.DEADLINE_EXCEEDED: (
        504,
        "The request timed out. Check its status before retrying.",
        False,
    ),
    ErrorCode.INTERNAL_ERROR: (500, "The request could not be completed.", False),
}
COMMIT_ERROR_CODES = frozenset(
    {
        ErrorCode.PERSISTENCE_FAILED,
        ErrorCode.CLEANUP_PENDING,
        ErrorCode.POLICY_CHANGED,
        ErrorCode.DEADLINE_EXCEEDED,
        ErrorCode.INTERNAL_ERROR,
    }
)


def _canonical_uuid(value):
    if isinstance(value, str) and not _UUID.fullmatch(value):
        raise ValueError("Invalid UUID")
    return value


class CreateChatRequest(Contract):
    request_id: UUID

    _uuid = field_validator("request_id", mode="before")(_canonical_uuid)


class TurnRequest(CreateChatRequest):
    message: str = Field(min_length=1, max_length=MAX_MESSAGE_CHARACTERS)
    expected_version: int = Field(ge=0, le=MAX_SAFE_INTEGER)

    @field_validator("message")
    @classmethod
    def nonblank(cls, value):
        if not value.strip():
            raise ValueError("Message must not be blank")
        return value


class ChatTurnData(Contract):
    session_id: UUID
    mode: Literal["saved", "temporary"]
    version: int = Field(ge=1, le=MAX_SAFE_INTEGER)
    persistence: Literal["committed", "not_saved"]
    response: StructuredResponse

    _uuid = field_validator("session_id", mode="before")(_canonical_uuid)

    @model_validator(mode="after")
    def persistence_matches_mode(self):
        if self.persistence != ("committed" if self.mode == "saved" else "not_saved"):
            raise ValueError("Inconsistent persistence")
        return self


class ChatResultEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    data: ChatTurnData


class SavedRequestData(Contract):
    status: Literal["processing", "committed", "failed", "interrupted", "unknown"]
    result: ChatTurnData | None

    @model_validator(mode="after")
    def committed_result(self):
        if (self.status == "committed") != (self.result is not None) or (
            self.result is not None and self.result.mode != "saved"
        ):
            raise ValueError("Only a committed saved turn carries a result")
        return self


class SavedRequestEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    data: SavedRequestData


class TemporaryRequestData(Contract):
    """Memory-only recovery state. It is never stored and ends with the chat."""

    status: Literal["processing", "committed", "retry_allowed", "unknown"]
    result: ChatTurnData | None

    @model_validator(mode="after")
    def committed_result(self):
        if (self.status == "committed") != (self.result is not None) or (
            self.result is not None and self.result.mode != "temporary"
        ):
            raise ValueError("Only a committed temporary turn carries a result")
        return self


class TemporaryRequestEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    data: TemporaryRequestData


class TemporaryChatData(Contract):
    id: UUID
    version: int = Field(ge=0, le=MAX_SAFE_INTEGER)
    mode: Literal["temporary"] = "temporary"
    persistence: Literal["not_saved"] = "not_saved"


class TemporaryChatEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    data: TemporaryChatData


class SavedChatSummary(Contract):
    id: UUID
    title: Literal["New chat"]
    version: int = Field(ge=0, le=MAX_SAFE_INTEGER)
    last_activity_at: datetime


class SavedChatData(SavedChatSummary):
    mode: Literal["saved"] = "saved"


class SavedChatEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    data: SavedChatData


class SavedChatPageData(Contract):
    chats: tuple[SavedChatSummary, ...] = Field(max_length=100)
    next_cursor: str | None = Field(max_length=4096)


class SavedChatPageEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    data: SavedChatPageData


class SavedHistoryItem(Contract):
    id: UUID
    sequence: int = Field(ge=1, le=MAX_SAFE_INTEGER)
    user_message: None = None
    response: StructuredResponse
    committed_at: datetime


class HistoryPage(Contract):
    next_cursor: str | None = Field(max_length=4096)
    notice: (
        Literal[
            "Some saved messages are hidden because current access does not allow them."
        ]
        | None
    )


class SavedHistoryData(HistoryPage):
    turns: tuple[SavedHistoryItem, ...] = Field(max_length=100)


class SavedHistoryEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    data: SavedHistoryData


class ReviewChatSummary(Contract):
    id: UUID
    title: Literal["New chat"]
    last_activity_at: datetime


class ReviewChatPage(Contract):
    chats: tuple[ReviewChatSummary, ...] = Field(max_length=100)
    next_cursor: str | None = Field(max_length=4096)


class ReviewChatEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    data: ReviewChatPage


class ReviewTurn(Contract):
    id: UUID
    response: StructuredResponse
    committed_at: datetime


class ReviewTurnPage(HistoryPage):
    turns: tuple[ReviewTurn, ...] = Field(max_length=100)


class ReviewTurnEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    data: ReviewTurnPage


class OwnScopeChoice(Contract):
    dataset: Literal["byd-leads-new", "byd-panel"]
    sites: list[str] = Field(min_length=1, max_length=100)
    fields: list[str] = Field(min_length=1, max_length=100)
    tools: list[str] = Field(max_length=100)
    metrics: list[str] = Field(max_length=100)
    record_mode: Literal["assigned", "selected", "all_permitted"]


class OwnAccessData(Contract):
    model_config = ConfigDict(
        json_schema_extra={
            "allOf": [
                {
                    "if": {
                        "type": "object",
                        "properties": {"access_status": {"const": "approved"}},
                        "required": ["access_status"],
                    },
                    "then": {
                        "type": "object",
                        "properties": {"role": {"type": "string", "minLength": 1}},
                    },
                    "else": {
                        "type": "object",
                        "properties": {
                            "role": {"type": "null"},
                            "capabilities": {"type": "array", "maxItems": 0},
                            "scope_choices": {"type": "array", "maxItems": 0},
                        },
                    },
                }
            ]
        }
    )
    access_status: Literal["pending", "approved", "rejected", "revoked"]
    role: str | None = Field(max_length=100)
    capabilities: list[
        Literal["chat", "review_saved_chats", "manage_access", "manage_settings"]
    ] = Field(max_length=4)
    scope_choices: list[OwnScopeChoice] = Field(max_length=100)

    @model_validator(mode="after")
    def status_scope(self):
        if self.access_status != "approved" and (
            self.role is not None or self.capabilities or self.scope_choices
        ):
            raise ValueError("Unapproved users cannot receive access choices")
        if self.access_status == "approved" and not self.role:
            raise ValueError("Approved users require a role")
        return self


class OwnAccessEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    data: OwnAccessData


class OwnRequestData(Contract):
    id: UUID
    status: Literal["pending"]


class OwnRequestEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    data: OwnRequestData


class AdminScopeGrant(Contract):
    dataset: Literal["byd-leads-new", "byd-panel"]
    sites: tuple[str, ...] = Field(min_length=1, max_length=100)
    record_mode: Literal["assigned", "selected", "all_permitted"]
    selected_records: tuple[str, ...] = Field(max_length=100)
    fields: tuple[str, ...] = Field(min_length=1, max_length=100)
    metrics: tuple[str, ...] = Field(max_length=100)
    tools: tuple[str, ...] = Field(max_length=100)

    @model_validator(mode="after")
    def selection(self):
        if (self.record_mode == "selected") != bool(self.selected_records):
            raise ValueError("Selected records require handles")
        if any(not handle or len(handle) > 4096 for handle in self.selected_records):
            raise ValueError("Invalid record handle")
        return self


class AdminDecisionRequest(Contract):
    decision: Literal["approve", "reject"]
    role_id: UUID | None
    scope_limit: tuple[AdminScopeGrant, ...] = Field(max_length=100)
    expected_policy_version: int = Field(ge=0, le=MAX_SAFE_INTEGER)

    @model_validator(mode="after")
    def decision_scope(self):
        if self.decision == "approve":
            if self.role_id is None:
                raise ValueError("Approval requires scope")
        elif self.role_id is not None or self.scope_limit:
            raise ValueError("Rejection cannot grant scope")
        return self


class AdminPreapprovalRequest(Contract):
    email: str = Field(min_length=3, max_length=254)
    role_id: UUID
    scope_limit: tuple[AdminScopeGrant, ...] = Field(min_length=1, max_length=100)
    expires_at: datetime | None
    expected_policy_version: int = Field(ge=0, le=MAX_SAFE_INTEGER)

    @field_validator("email")
    @classmethod
    def valid_email(cls, value):
        return UserRecord.email(value)

    @field_validator("expires_at")
    @classmethod
    def valid_expiry(cls, value):
        if value is not None and value.utcoffset() != timedelta(0):
            raise ValueError("Expiry must use UTC")
        return utc_datetime(value) if value is not None else None


class AdminRevokeRequest(Contract):
    expected_policy_version: int = Field(ge=0, le=MAX_SAFE_INTEGER)


class AdminMutationData(Contract):
    id: UUID
    status: Literal["approved", "rejected", "pending", "revoked"]
    policy_version: int = Field(ge=0, le=MAX_SAFE_INTEGER)


class AdminMutationEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    data: AdminMutationData


class AdminRequestItem(Contract):
    id: UUID
    user_id: UUID
    email: str = Field(min_length=3, max_length=254)
    status: Literal["pending", "approved", "rejected"]
    created_at: datetime


class AdminRequestPage(Contract):
    items: list[AdminRequestItem] = Field(max_length=100)
    next_cursor: str | None = Field(max_length=4096)
    policy_version: int = Field(ge=0, le=MAX_SAFE_INTEGER)


class AdminRequestPageEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    data: AdminRequestPage


class AdminRoleCreateRequest(Contract):
    name_key: str = Field(min_length=1, max_length=100, pattern=r"^[a-z0-9_-]+$")
    active: bool
    capabilities: tuple[
        Literal["chat", "review_saved_chats", "manage_access", "manage_settings"], ...
    ] = Field(default=(), max_length=4)
    grants: tuple[AdminScopeGrant, ...] = Field(default=(), max_length=100)
    expected_policy_version: int = Field(ge=0, le=MAX_SAFE_INTEGER)

    @field_validator("capabilities")
    @classmethod
    def unique_capabilities(cls, value):
        if len(set(value)) != len(value):
            raise ValueError("Capabilities must be unique")
        return value


class AdminRoleUpdateRequest(Contract):
    name_key: str = Field(min_length=1, max_length=100, pattern=r"^[a-z0-9_-]+$")
    active: bool
    capabilities: tuple[
        Literal["chat", "review_saved_chats", "manage_access", "manage_settings"], ...
    ] = Field(default=(), max_length=4)
    grants: tuple[AdminScopeGrant, ...] = Field(default=(), max_length=100)
    expected_version: int = Field(ge=0, le=MAX_SAFE_INTEGER)
    expected_policy_version: int = Field(ge=0, le=MAX_SAFE_INTEGER)

    @field_validator("capabilities")
    @classmethod
    def unique_capabilities(cls, value):
        if len(set(value)) != len(value):
            raise ValueError("Capabilities must be unique")
        return value


class AdminUserAccessUpdateRequest(Contract):
    approval_status: Literal["approved", "revoked"]
    role_id: UUID | None = None
    scope_limit: tuple[AdminScopeGrant, ...] = Field(default=(), max_length=100)
    expected_version: int = Field(ge=0, le=MAX_SAFE_INTEGER)
    expected_policy_version: int = Field(ge=0, le=MAX_SAFE_INTEGER)

    _role_id = field_validator("role_id", mode="before")(_canonical_uuid)

    @model_validator(mode="after")
    def access_update_scope(self):
        if self.approval_status == "approved":
            if self.role_id is None:
                raise ValueError("Approval requires role and scope")
        elif self.role_id is not None or self.scope_limit:
            raise ValueError("Revocation cannot specify role or scope")
        return self


class AdminRoleMutationData(Contract):
    id: UUID
    version: int = Field(ge=0, le=MAX_SAFE_INTEGER)
    policy_version: int = Field(ge=0, le=MAX_SAFE_INTEGER)

    _id = field_validator("id", mode="before")(_canonical_uuid)


class AdminRoleMutationEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    data: AdminRoleMutationData


class AdminUserAccessMutationData(Contract):
    id: UUID
    approval_status: Literal["approved", "revoked"]
    version: int = Field(ge=0, le=MAX_SAFE_INTEGER)
    policy_version: int = Field(ge=0, le=MAX_SAFE_INTEGER)

    _id = field_validator("id", mode="before")(_canonical_uuid)


class AdminUserAccessMutationEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    data: AdminUserAccessMutationData


class AdminRoleItem(Contract):
    id: UUID
    name_key: str = Field(min_length=1, max_length=100)
    active: bool
    version: int = Field(ge=0, le=MAX_SAFE_INTEGER)
    capabilities: tuple[
        Literal["chat", "review_saved_chats", "manage_access", "manage_settings"], ...
    ] = Field(max_length=4)
    grants: tuple[AdminScopeGrant, ...] = Field(max_length=100)

    _id = field_validator("id", mode="before")(_canonical_uuid)


class AdminRolePage(Contract):
    items: list[AdminRoleItem] = Field(max_length=100)
    next_cursor: str | None = Field(default=None, max_length=4096)
    policy_version: int = Field(ge=0, le=MAX_SAFE_INTEGER)


class AdminRolePageEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    data: AdminRolePage


class AdminMappingState(Contract):
    dataset: Literal["byd-leads-new", "byd-panel"]
    site: str = Field(min_length=1, max_length=100, pattern=r"^[a-zA-Z0-9_-]+$")
    version: int = Field(ge=0, le=MAX_SAFE_INTEGER)


class AdminUserItem(Contract):
    id: UUID
    email: str = Field(min_length=3, max_length=254)
    display_name: str | None = Field(default=None, max_length=200)
    approval_status: Literal["pending", "approved", "rejected", "revoked"]
    version: int = Field(ge=0, le=MAX_SAFE_INTEGER)
    role_id: UUID | None = None
    scope_limit: tuple[AdminScopeGrant, ...] = Field(default=(), max_length=100)
    mappings: tuple[AdminMappingState, ...] = Field(max_length=2)

    _id = field_validator("id", mode="before")(_canonical_uuid)
    _role_id = field_validator("role_id", mode="before")(_canonical_uuid)


class AdminUserPage(Contract):
    items: list[AdminUserItem] = Field(max_length=100)
    next_cursor: str | None = Field(default=None, max_length=4096)
    policy_version: int = Field(ge=0, le=MAX_SAFE_INTEGER)


class AdminUserPageEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    data: AdminUserPage


class ApiError(Contract):
    code: ErrorCode
    message: str = Field(min_length=1, max_length=200)
    retryable: bool
    commit_state: Literal["not_committed", "unknown"] | None = None

    @model_validator(mode="after")
    def fixed_catalog(self):
        _, message, retryable = ERROR_CATALOG[self.code]
        if self.message != message or self.retryable != retryable:
            raise ValueError("Error must use the safe catalog")
        if self.commit_state is not None and self.code not in COMMIT_ERROR_CODES:
            raise ValueError("Commit state is not valid for this error")
        return self


class ErrorEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    error: ApiError


class AdminChoiceScope(Contract):
    dataset: Literal["byd-leads-new", "byd-panel"]
    sites: tuple[str, ...] = Field(max_length=100)
    fields: tuple[str, ...] = Field(max_length=100)
    tools: tuple[str, ...] = Field(max_length=100)
    metrics: tuple[str, ...] = Field(max_length=100)
    record_mode: Literal["assigned", "selected", "all_permitted"]


class AdminStaffChoice(Contract):
    name: str = Field(min_length=1, max_length=100)
    handle: str = Field(min_length=1, max_length=4096)


class AdminOptionsData(Contract):
    policy_version: int = Field(ge=0)
    scopes: tuple[AdminChoiceScope, ...] = Field(max_length=100)
    staff_available: bool
    staff: tuple[AdminStaffChoice, ...] = Field(max_length=20)
    records: tuple[str, ...] = Field(max_length=25)


class AdminOptionsEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    data: AdminOptionsData


class AdminMappingRequest(Contract):
    expected_policy_version: int = Field(ge=0)
    expected_version: int | None = Field(ge=0)
    site: str = Field(min_length=1, max_length=100, pattern=r"^[a-zA-Z0-9_-]+$")
    staff_handle: str = Field(min_length=1, max_length=4096)


class AdminMappingData(Contract):
    id: UUID
    version: int = Field(ge=0)
    policy_version: int = Field(ge=0)
    site: str = Field(min_length=1, max_length=100, pattern=r"^[a-zA-Z0-9_-]+$")


class AdminMappingEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    data: AdminMappingData


class AdminSiteSetting(Contract):
    setting_id: Literal["sites"]
    sites: tuple[SiteConfiguration, ...] = Field(max_length=100)


class AdminRetentionSetting(Contract):
    setting_id: Literal["retention"]
    saved_retention_days: None
    audit_retention_days: None


class AdminDisclosureSetting(Contract):
    setting_id: Literal["disclosure"]
    disclosure_enabled: Literal[False]


AdminSettingValue = AdminSiteSetting | AdminRetentionSetting | AdminDisclosureSetting


class AdminSettingsRequest(Contract):
    expected_policy_version: int = Field(ge=0)
    expected_version: int | None = Field(ge=0)
    setting: AdminSettingValue


class AdminSettingItem(Contract):
    version: int | None = Field(ge=0)
    setting: AdminSettingValue


class AdminSettingsData(Contract):
    policy_version: int = Field(ge=0)
    settings: tuple[AdminSettingItem, ...] = Field(min_length=1, max_length=3)


class AdminSettingsEnvelope(CreateChatRequest):
    schema_version: Literal[1] = 1
    data: AdminSettingsData


PUBLIC_MODELS = (
    TemporaryChatEnvelope,
    TemporaryRequestEnvelope,
    SavedChatEnvelope,
    SavedChatPageEnvelope,
    SavedHistoryEnvelope,
    ReviewChatEnvelope,
    ReviewTurnEnvelope,
    SavedRequestEnvelope,
    AdminOptionsEnvelope,
    AdminMappingRequest,
    AdminMappingEnvelope,
    AdminSettingsRequest,
    AdminSettingsEnvelope,
    CreateChatRequest,
    TurnRequest,
    ChatResultEnvelope,
    ErrorEnvelope,
    OwnAccessEnvelope,
    OwnRequestEnvelope,
    AdminDecisionRequest,
    AdminPreapprovalRequest,
    AdminRevokeRequest,
    AdminMutationEnvelope,
    AdminRequestPageEnvelope,
    AdminRoleCreateRequest,
    AdminRoleUpdateRequest,
    AdminUserAccessUpdateRequest,
    AdminRoleMutationEnvelope,
    AdminUserAccessMutationEnvelope,
    AdminRolePageEnvelope,
    AdminUserPageEnvelope,
)


def _bounded_tree(value):
    stack = [(value, 0)]
    nodes = 0
    while stack:
        current, depth = stack.pop()
        nodes += 1
        if depth > MAX_JSON_DEPTH or nodes > MAX_JSON_NODES:
            raise ValueError("JSON structure exceeds contract bounds")
        if isinstance(current, dict):
            for key, value in current.items():
                if (
                    key in {"request_id", "session_id"}
                    or (key in {"id", "role_id", "user_id"} and value is not None)
                ) and (not isinstance(value, str) or not _UUID.fullmatch(value)):
                    raise ValueError("Invalid wire UUID")
                if (
                    key
                    in {
                        "start_local",
                        "end_local",
                        "start_utc",
                        "end_utc",
                        "retrieved_at",
                    }
                    and value is not None
                ):
                    if not isinstance(value, str) or not _DATETIME.fullmatch(value):
                        raise ValueError("Invalid wire timestamp")
                    if key not in {"start_local", "end_local"} and not value.endswith(
                        ("Z", "+00:00")
                    ):
                        raise ValueError("Wire timestamp must use UTC")
            stack.extend((v, depth + 1) for v in current.values())
        elif isinstance(current, list):
            stack.extend((v, depth + 1) for v in current)
        elif type(current) in {int, float} and (
            type(current) is float
            or not math.isfinite(current)
            or abs(current) > MAX_SAFE_INTEGER
        ):
            raise ValueError("Number is outside the shared wire range")


def _unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON key")
        result[key] = value
    return result


def _invalid_constant(_value):
    raise ValueError("Nonfinite JSON number")


def _explicit_wire_fields(expected, actual):
    if type(expected) is not type(actual):
        # Pydantic literal equality can otherwise accept true as the constant 1
        # or zero as false. Keep JSON types aligned with the frontend schema.
        raise ValueError("Wire types differ")
    if isinstance(expected, dict):
        for key, value in expected.items():
            if key == "commit_state" and key not in actual:
                continue
            if key not in actual:
                raise ValueError("Wire field is missing")
            _explicit_wire_fields(value, actual[key])
    elif isinstance(expected, list):
        for value, supplied in zip(expected, actual, strict=True):
            _explicit_wire_fields(value, supplied)


def parse_contract(model, raw: bytes):
    """Validate bounded UTF-8 JSON without returning raw Pydantic error details.

    Only explicitly exported models qualify. This is not a replacement for the
    future pre-body ingress limits, authorization or admission controls.
    """
    try:
        if model not in PUBLIC_MODELS or not isinstance(raw, bytes):
            raise ValueError()
        maximum = (
            MAX_REQUEST_BYTES
            if model
            in {
                TurnRequest,
                CreateChatRequest,
                AdminDecisionRequest,
                AdminPreapprovalRequest,
                AdminRevokeRequest,
                AdminMappingRequest,
                AdminSettingsRequest,
            }
            else MAX_WIRE_BYTES
        )
        if len(raw) > maximum:
            raise ValueError()
        decoded = json.loads(
            raw.decode("utf-8"),
            object_pairs_hook=_unique_object,
            parse_constant=_invalid_constant,
        )
        _bounded_tree(decoded)
        # Keep Pydantic JSON mode for strict UUID/datetime parsing.
        result = model.model_validate_json(raw)
        _explicit_wire_fields(result.model_dump(mode="json", warnings="error"), decoded)
        return result
    except Exception:
        raise InvalidContract("Request or response is invalid.") from None
