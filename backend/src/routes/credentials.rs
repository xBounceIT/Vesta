use std::collections::BTreeMap;

use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use sqlx::FromRow;
use uuid::Uuid;

use crate::{
    auth::AuthenticatedUser,
    crypto::VaultCrypto,
    error::{AppError, AppResult},
    models::{
        CreateCredentialRequest, CredentialDto, CredentialMetadataDto, CustomField,
        CustomFieldType, TotpCodeDto, UpdateCredentialRequest, is_valid_linked_id,
    },
    routes::{record_audit, require_vault_role},
    AppState,
};

fn append_audit_suffix(mut details: String, audit_suffix: Option<&str>) -> String {
    if let Some(tag) = audit_suffix {
        details.push_str(&format!(" [{tag}]"));
    }
    details
}

#[derive(Debug, Deserialize)]
pub struct ListCredentialsQuery {
    pub vault_id: Option<String>,
    pub q: Option<String>,
    pub favorite: Option<bool>,
    pub category: Option<String>,
}

#[derive(Debug, FromRow)]
struct CredentialRow {
    id: String,
    vault_id: String,
    vault_name: String,
    vault_color: String,
    vault_role: String,
    title: String,
    username: String,
    url: String,
    category: String,
    password_ciphertext: String,
    password_nonce: String,
    notes_ciphertext: String,
    notes_nonce: String,
    extra_fields_ciphertext: String,
    extra_fields_nonce: String,
    custom_fields_ciphertext: String,
    custom_fields_nonce: String,
    favorite: bool,
    created_by: String,
    created_by_name: String,
    updated_by: String,
    updated_by_name: String,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

fn decrypt_json_blob<T>(crypto: &VaultCrypto, ciphertext: &str, nonce: &str) -> AppResult<T>
where
    T: serde::de::DeserializeOwned + Default,
{
    if ciphertext.is_empty() || nonce.is_empty() {
        return Ok(T::default());
    }
    let json_str = crypto.decrypt(ciphertext, nonce)?;
    Ok(serde_json::from_str(&json_str).unwrap_or_default())
}

fn decrypt_credential_row(state: &AppState, row: CredentialRow) -> AppResult<CredentialDto> {
    let password = state
        .crypto
        .decrypt(&row.password_ciphertext, &row.password_nonce)?;
    let notes = state
        .crypto
        .decrypt(&row.notes_ciphertext, &row.notes_nonce)?;
    let fields: BTreeMap<String, String> = decrypt_json_blob(
        &state.crypto,
        &row.extra_fields_ciphertext,
        &row.extra_fields_nonce,
    )?;
    let custom_fields: Vec<CustomField> = decrypt_json_blob(
        &state.crypto,
        &row.custom_fields_ciphertext,
        &row.custom_fields_nonce,
    )?;

    Ok(CredentialDto {
        id: row.id,
        vault_id: row.vault_id,
        vault_name: row.vault_name,
        vault_color: row.vault_color,
        vault_role: row.vault_role,
        title: row.title,
        username: row.username,
        password,
        url: row.url,
        category: row.category,
        notes,
        fields,
        custom_fields,
        favorite: row.favorite,
        created_by: row.created_by,
        created_by_name: row.created_by_name,
        updated_by: row.updated_by,
        updated_by_name: row.updated_by_name,
        created_at: row.created_at,
        updated_at: row.updated_at,
    })
}

async fn fetch_credential_dto(
    state: &AppState,
    credential_id: &str,
    user: &AuthenticatedUser,
) -> AppResult<CredentialDto> {
    if let Some(sa_role) = user.service_account_vault_role() {
        let row: Option<CredentialRow> = sqlx::query_as(
            r#"
            SELECT
                c.id,
                c.vault_id,
                v.name AS vault_name,
                v.color AS vault_color,
                $2::TEXT AS vault_role,
                c.title,
                c.username,
                c.url,
                c.category,
                c.password_ciphertext,
                c.password_nonce,
                c.notes_ciphertext,
                c.notes_nonce,
                c.extra_fields_ciphertext,
                c.extra_fields_nonce,
                c.custom_fields_ciphertext,
                c.custom_fields_nonce,
                c.favorite,
                c.created_by,
                cb.name AS created_by_name,
                c.updated_by,
                ub.name AS updated_by_name,
                c.created_at,
                c.updated_at
            FROM credentials c
            INNER JOIN vaults v ON v.id = c.vault_id
            INNER JOIN users cb ON cb.id = c.created_by
            INNER JOIN users ub ON ub.id = c.updated_by
            WHERE c.id = $1
            LIMIT 1
            "#,
        )
        .bind(credential_id)
        .bind(sa_role)
        .fetch_optional(&state.db)
        .await?;

        let row = row.ok_or_else(|| AppError::NotFound("Credenziale non trovata".to_string()))?;
        user.ensure_credential_allowed(&row.id, &row.vault_id)?;
        return decrypt_credential_row(state, row);
    }

    let row: Option<CredentialRow> = sqlx::query_as(
        r#"
        WITH user_vault_roles AS (
            SELECT
                vault_id,
                CASE MAX(role_rank)
                    WHEN 3 THEN 'owner'
                    WHEN 2 THEN 'editor'
                    ELSE 'viewer'
                END AS role
            FROM (
                SELECT
                    vm.vault_id,
                    CASE vm.role WHEN 'owner' THEN 3 WHEN 'editor' THEN 2 ELSE 1 END AS role_rank
                FROM vault_members vm
                WHERE vm.user_id = $2 OR LOWER(vm.member_email) = LOWER($3)

                UNION ALL

                SELECT
                    vg.vault_id,
                    CASE vg.role WHEN 'editor' THEN 2 ELSE 1 END AS role_rank
                FROM vault_groups vg
                INNER JOIN group_members gm ON gm.group_id = vg.group_id
                WHERE gm.user_id = $2 OR LOWER(gm.member_email) = LOWER($3)

                UNION ALL

                SELECT
                    v.id AS vault_id,
                    CASE
                        WHEN gm.role = 'owner' OR v.owner_id = $2 THEN 3
                        ELSE COALESCE(
                            (
                                SELECT CASE vg.role WHEN 'editor' THEN 2 ELSE 1 END
                                FROM vault_groups vg
                                WHERE vg.vault_id = v.id AND vg.group_id = v.owner_group_id
                                LIMIT 1
                            ),
                            2
                        )
                    END AS role_rank
                FROM vaults v
                INNER JOIN group_members gm ON gm.group_id = v.owner_group_id
                WHERE v.owner_group_id IS NOT NULL
                  AND (gm.user_id = $2 OR LOWER(gm.member_email) = LOWER($3))
            ) AS raw_roles
            GROUP BY vault_id
        )
        SELECT
            c.id,
            c.vault_id,
            v.name AS vault_name,
            v.color AS vault_color,
            uvr.role AS vault_role,
            c.title,
            c.username,
            c.url,
            c.category,
            c.password_ciphertext,
            c.password_nonce,
            c.notes_ciphertext,
            c.notes_nonce,
            c.extra_fields_ciphertext,
            c.extra_fields_nonce,
            c.custom_fields_ciphertext,
            c.custom_fields_nonce,
            c.favorite,
            c.created_by,
            cb.name AS created_by_name,
            c.updated_by,
            ub.name AS updated_by_name,
            c.created_at,
            c.updated_at
        FROM credentials c
        INNER JOIN vaults v ON v.id = c.vault_id
        INNER JOIN user_vault_roles uvr ON uvr.vault_id = v.id
        INNER JOIN users cb ON cb.id = c.created_by
        INNER JOIN users ub ON ub.id = c.updated_by
        WHERE c.id = $1
        LIMIT 1
        "#,
    )
    .bind(credential_id)
    .bind(&user.id)
    .bind(&user.email)
    .fetch_optional(&state.db)
    .await?;

    let row = row.ok_or_else(|| AppError::NotFound("Credenziale non trovata".to_string()))?;
    user.ensure_vault_allowed(&row.vault_id)?;
    decrypt_credential_row(state, row)
}

pub async fn list_credentials(
    State(state): State<AppState>,
    user: AuthenticatedUser,
    Query(query): Query<ListCredentialsQuery>,
) -> AppResult<Json<Vec<CredentialDto>>> {
    let search = query.q.unwrap_or_default().trim().to_lowercase();
    let search_pattern = format!("%{}%", search);
    let fav_only = query.favorite.unwrap_or(false);
    let category = query.category.unwrap_or_default().trim().to_lowercase();

    if let Some(ref sa) = user.service_account {
        if let Some(ref req_vault_id) = query.vault_id {
            let has_vault_scope = sa.vault_ids.iter().any(|vid| vid == req_vault_id);
            let has_cred_in_vault = if !has_vault_scope && !sa.credential_ids.is_empty() {
                let found: Option<(String,)> = sqlx::query_as(
                    "SELECT id FROM credentials WHERE vault_id = $1 AND id = ANY($2) LIMIT 1",
                )
                .bind(req_vault_id)
                .bind(&sa.credential_ids)
                .fetch_optional(&state.db)
                .await?;
                found.is_some()
            } else {
                false
            };

            if !has_vault_scope && !has_cred_in_vault {
                return Err(AppError::Forbidden(
                    "Questo Service Account non è autorizzato ad accedere a questa cartella"
                        .to_string(),
                ));
            }
        }

        if sa.vault_ids.is_empty() && sa.credential_ids.is_empty() {
            return Ok(Json(Vec::new()));
        }

        let sa_role = user.service_account_vault_role().unwrap_or("viewer");
        let rows: Vec<CredentialRow> = sqlx::query_as(
            r#"
            SELECT
                c.id,
                c.vault_id,
                v.name AS vault_name,
                v.color AS vault_color,
                $3::TEXT AS vault_role,
                c.title,
                c.username,
                c.url,
                c.category,
                c.password_ciphertext,
                c.password_nonce,
                c.notes_ciphertext,
                c.notes_nonce,
                c.extra_fields_ciphertext,
                c.extra_fields_nonce,
                c.custom_fields_ciphertext,
                c.custom_fields_nonce,
                c.favorite,
                c.created_by,
                cb.name AS created_by_name,
                c.updated_by,
                ub.name AS updated_by_name,
                c.created_at,
                c.updated_at
            FROM credentials c
            INNER JOIN vaults v ON v.id = c.vault_id
            INNER JOIN users cb ON cb.id = c.created_by
            INNER JOIN users ub ON ub.id = c.updated_by
            WHERE (c.vault_id = ANY($1) OR c.id = ANY($2))
              AND ($4::TEXT IS NULL OR c.vault_id = $4)
              AND (NOT $5 OR c.favorite = TRUE)
              AND ($6 = '' OR LOWER(c.category) = $6)
              AND (
                $7 = '%%'
                OR c.title ILIKE $7
                OR c.username ILIKE $7
                OR c.url ILIKE $7
                OR v.name ILIKE $7
              )
            ORDER BY c.favorite DESC, c.updated_at DESC
            "#,
        )
        .bind(&sa.vault_ids)
        .bind(&sa.credential_ids)
        .bind(sa_role)
        .bind(&query.vault_id)
        .bind(fav_only)
        .bind(&category)
        .bind(&search_pattern)
        .fetch_all(&state.db)
        .await?;

        let mut credentials = Vec::with_capacity(rows.len());
        for row in rows {
            credentials.push(decrypt_credential_row(&state, row)?);
        }
        return Ok(Json(credentials));
    }

    if let Some(ref vault_id) = query.vault_id {
        require_vault_role(&state.db, vault_id, &user, &["owner", "editor", "viewer"]).await?;
    }

    let rows: Vec<CredentialRow> = sqlx::query_as(
        r#"
        WITH user_vault_roles AS (
            SELECT
                vault_id,
                CASE MAX(role_rank)
                    WHEN 3 THEN 'owner'
                    WHEN 2 THEN 'editor'
                    ELSE 'viewer'
                END AS role
            FROM (
                SELECT
                    vm.vault_id,
                    CASE vm.role WHEN 'owner' THEN 3 WHEN 'editor' THEN 2 ELSE 1 END AS role_rank
                FROM vault_members vm
                WHERE vm.user_id = $1 OR LOWER(vm.member_email) = LOWER($2)

                UNION ALL

                SELECT
                    vg.vault_id,
                    CASE vg.role WHEN 'editor' THEN 2 ELSE 1 END AS role_rank
                FROM vault_groups vg
                INNER JOIN group_members gm ON gm.group_id = vg.group_id
                WHERE gm.user_id = $1 OR LOWER(gm.member_email) = LOWER($2)

                UNION ALL

                SELECT
                    v.id AS vault_id,
                    CASE
                        WHEN gm.role = 'owner' OR v.owner_id = $1 THEN 3
                        ELSE COALESCE(
                            (
                                SELECT CASE vg.role WHEN 'editor' THEN 2 ELSE 1 END
                                FROM vault_groups vg
                                WHERE vg.vault_id = v.id AND vg.group_id = v.owner_group_id
                                LIMIT 1
                            ),
                            2
                        )
                    END AS role_rank
                FROM vaults v
                INNER JOIN group_members gm ON gm.group_id = v.owner_group_id
                WHERE v.owner_group_id IS NOT NULL
                  AND (gm.user_id = $1 OR LOWER(gm.member_email) = LOWER($2))
            ) AS raw_roles
            GROUP BY vault_id
        )
        SELECT
            c.id,
            c.vault_id,
            v.name AS vault_name,
            v.color AS vault_color,
            uvr.role AS vault_role,
            c.title,
            c.username,
            c.url,
            c.category,
            c.password_ciphertext,
            c.password_nonce,
            c.notes_ciphertext,
            c.notes_nonce,
            c.extra_fields_ciphertext,
            c.extra_fields_nonce,
            c.custom_fields_ciphertext,
            c.custom_fields_nonce,
            c.favorite,
            c.created_by,
            cb.name AS created_by_name,
            c.updated_by,
            ub.name AS updated_by_name,
            c.created_at,
            c.updated_at
        FROM credentials c
        INNER JOIN vaults v ON v.id = c.vault_id
        INNER JOIN user_vault_roles uvr ON uvr.vault_id = v.id
        INNER JOIN users cb ON cb.id = c.created_by
        INNER JOIN users ub ON ub.id = c.updated_by
        WHERE ($3::TEXT IS NULL OR c.vault_id = $3)
          AND (NOT $4 OR c.favorite = TRUE)
          AND ($5 = '' OR LOWER(c.category) = $5)
          AND (
            $6 = '%%'
            OR c.title ILIKE $6
            OR c.username ILIKE $6
            OR c.url ILIKE $6
            OR v.name ILIKE $6
          )
        ORDER BY c.favorite DESC, c.updated_at DESC
        "#,
    )
    .bind(&user.id)
    .bind(&user.email)
    .bind(&query.vault_id)
    .bind(fav_only)
    .bind(&category)
    .bind(&search_pattern)
    .fetch_all(&state.db)
    .await?;

    let mut credentials = Vec::with_capacity(rows.len());
    for row in rows {
        if !user.can_access_vault(&row.vault_id) {
            continue;
        }
        credentials.push(decrypt_credential_row(&state, row)?);
    }

    Ok(Json(credentials))
}

pub(crate) async fn list_credential_metadata_for_user(
    state: &AppState,
    user: &AuthenticatedUser,
    query: ListCredentialsQuery,
) -> AppResult<Vec<CredentialMetadataDto>> {
    user.require_non_service_account()?;

    let search = query.q.unwrap_or_default().trim().to_lowercase();
    let search_pattern = format!("%{}%", search);
    let fav_only = query.favorite.unwrap_or(false);
    let category = query.category.unwrap_or_default().trim().to_lowercase();

    if let Some(ref vault_id) = query.vault_id {
        require_vault_role(&state.db, vault_id, user, &["owner", "editor", "viewer"]).await?;
    }

    let rows: Vec<CredentialMetadataDto> = sqlx::query_as(
        r#"
        WITH user_vault_roles AS (
            SELECT
                vault_id,
                CASE MAX(role_rank)
                    WHEN 3 THEN 'owner'
                    WHEN 2 THEN 'editor'
                    ELSE 'viewer'
                END AS role
            FROM (
                SELECT
                    vm.vault_id,
                    CASE vm.role WHEN 'owner' THEN 3 WHEN 'editor' THEN 2 ELSE 1 END AS role_rank
                FROM vault_members vm
                WHERE vm.user_id = $1 OR LOWER(vm.member_email) = LOWER($2)

                UNION ALL

                SELECT
                    vg.vault_id,
                    CASE vg.role WHEN 'editor' THEN 2 ELSE 1 END AS role_rank
                FROM vault_groups vg
                INNER JOIN group_members gm ON gm.group_id = vg.group_id
                WHERE gm.user_id = $1 OR LOWER(gm.member_email) = LOWER($2)

                UNION ALL

                SELECT
                    v.id AS vault_id,
                    CASE
                        WHEN gm.role = 'owner' OR v.owner_id = $1 THEN 3
                        ELSE COALESCE(
                            (
                                SELECT CASE vg.role WHEN 'editor' THEN 2 ELSE 1 END
                                FROM vault_groups vg
                                WHERE vg.vault_id = v.id AND vg.group_id = v.owner_group_id
                                LIMIT 1
                            ),
                            2
                        )
                    END AS role_rank
                FROM vaults v
                INNER JOIN group_members gm ON gm.group_id = v.owner_group_id
                WHERE v.owner_group_id IS NOT NULL
                  AND (gm.user_id = $1 OR LOWER(gm.member_email) = LOWER($2))
            ) AS raw_roles
            GROUP BY vault_id
        )
        SELECT
            c.id,
            c.vault_id,
            v.name AS vault_name,
            v.color AS vault_color,
            uvr.role AS vault_role,
            c.title,
            c.username,
            c.url,
            c.category,
            c.favorite,
            c.created_by,
            cb.name AS created_by_name,
            c.updated_by,
            ub.name AS updated_by_name,
            c.created_at,
            c.updated_at
        FROM credentials c
        INNER JOIN vaults v ON v.id = c.vault_id
        INNER JOIN user_vault_roles uvr ON uvr.vault_id = v.id
        INNER JOIN users cb ON cb.id = c.created_by
        INNER JOIN users ub ON ub.id = c.updated_by
        WHERE ($3::TEXT IS NULL OR c.vault_id = $3)
          AND (NOT $4 OR c.favorite = TRUE)
          AND ($5 = '' OR LOWER(c.category) = $5)
          AND (
            $6 = '%%'
            OR c.title ILIKE $6
            OR c.username ILIKE $6
            OR c.url ILIKE $6
            OR v.name ILIKE $6
          )
        ORDER BY c.favorite DESC, c.updated_at DESC
        "#,
    )
    .bind(&user.id)
    .bind(&user.email)
    .bind(&query.vault_id)
    .bind(fav_only)
    .bind(&category)
    .bind(&search_pattern)
    .fetch_all(&state.db)
    .await?;

    Ok(rows
        .into_iter()
        .filter(|row| user.can_access_vault(&row.vault_id))
        .collect())
}

pub(crate) async fn get_credential_for_user(
    state: &AppState,
    user: &AuthenticatedUser,
    credential_id: &str,
    audit_suffix: Option<&str>,
) -> AppResult<CredentialDto> {
    let dto = fetch_credential_dto(state, credential_id, user).await?;
    let details = append_audit_suffix(
        format!(
            "Credenziale '{}' consultata nella cartella '{}'",
            dto.title, dto.vault_name
        ),
        audit_suffix,
    );

    record_audit(
        &state.db,
        &dto.vault_id,
        Some(&dto.id),
        user,
        "credential.accessed",
        &details,
    )
    .await?;

    Ok(dto)
}

pub(crate) async fn get_credential_otp_for_user(
    state: &AppState,
    user: &AuthenticatedUser,
    credential_id: &str,
    audit_suffix: Option<&str>,
) -> AppResult<TotpCodeDto> {
    let dto = fetch_credential_dto(state, credential_id, user).await?;
    let raw_totp = dto
        .fields
        .get("totp")
        .map(String::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| {
            AppError::NotFound("Nessun codice OTP configurato per questa credenziale".to_string())
        })?;

    let config = crate::otp::parse_totp_config(raw_totp).map_err(AppError::BadRequest)?;
    let otp = crate::otp::generate_totp_now(&dto.id, &config);

    let details = append_audit_suffix(
        format!(
            "Codice OTP generato per la credenziale '{}' nella cartella '{}'",
            dto.title, dto.vault_name
        ),
        audit_suffix,
    );

    record_audit(
        &state.db,
        &dto.vault_id,
        Some(&dto.id),
        user,
        "credential.accessed",
        &details,
    )
    .await?;

    Ok(otp)
}

pub async fn get_credential(
    State(state): State<AppState>,
    user: AuthenticatedUser,
    Path(credential_id): Path<String>,
) -> AppResult<Json<CredentialDto>> {
    let dto = get_credential_for_user(&state, &user, &credential_id, None).await?;
    Ok(Json(dto))
}

pub async fn get_credential_otp(
    State(state): State<AppState>,
    user: AuthenticatedUser,
    Path(credential_id): Path<String>,
) -> AppResult<impl axum::response::IntoResponse> {
    let dto = get_credential_otp_for_user(&state, &user, &credential_id, None).await?;
    Ok(([(axum::http::header::CACHE_CONTROL, "no-store")], Json(dto)))
}

pub(crate) async fn create_credential_for_user(
    state: &AppState,
    user: &AuthenticatedUser,
    payload: CreateCredentialRequest,
    audit_suffix: Option<&str>,
) -> AppResult<CredentialDto> {
    require_vault_role(&state.db, &payload.vault_id, user, &["owner", "editor"]).await?;

    let title = payload.title.trim();
    if title.is_empty() || title.len() > 140 {
        return Err(AppError::BadRequest(
            "Il titolo della credenziale deve essere tra 1 e 140 caratteri".to_string(),
        ));
    }

    let category = normalize_category(&payload.category);
    let mut fields = clean_extra_fields(&payload.fields);
    normalize_and_validate_totp_field(&mut fields)?;
    validate_credential_fields(
        &category,
        payload.username.trim(),
        &payload.password,
        &payload.notes,
        &fields,
    )?;
    let custom_fields = clean_custom_fields(&payload.custom_fields)?;

    let enc_password = state.crypto.encrypt(&payload.password)?;
    let enc_notes = state.crypto.encrypt(payload.notes.trim())?;
    let (extra_fields_ciphertext, extra_fields_nonce) =
        encrypt_extra_fields(&state.crypto, &fields)?;
    let (custom_fields_ciphertext, custom_fields_nonce) =
        encrypt_custom_fields(&state.crypto, &custom_fields)?;

    let id = Uuid::new_v4().to_string();
    let now = Utc::now();

    sqlx::query(
        r#"
        INSERT INTO credentials (
            id, vault_id, title, username, url, category,
            password_ciphertext, password_nonce,
            notes_ciphertext, notes_nonce,
            extra_fields_ciphertext, extra_fields_nonce,
            custom_fields_ciphertext, custom_fields_nonce,
            favorite, created_by, updated_by, created_at, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $16, $17, $17)
        "#,
    )
    .bind(&id)
    .bind(&payload.vault_id)
    .bind(title)
    .bind(payload.username.trim())
    .bind(payload.url.trim())
    .bind(&category)
    .bind(&enc_password.ciphertext)
    .bind(&enc_password.nonce)
    .bind(&enc_notes.ciphertext)
    .bind(&enc_notes.nonce)
    .bind(&extra_fields_ciphertext)
    .bind(&extra_fields_nonce)
    .bind(&custom_fields_ciphertext)
    .bind(&custom_fields_nonce)
    .bind(payload.favorite)
    .bind(&user.id)
    .bind(now)
    .execute(&state.db)
    .await?;

    let details = append_audit_suffix(
        format!("Credenziale '{}' creata", title),
        audit_suffix,
    );

    record_audit(
        &state.db,
        &payload.vault_id,
        Some(&id),
        user,
        "credential.created",
        &details,
    )
    .await?;

    fetch_credential_dto(state, &id, user).await
}

pub async fn create_credential(
    State(state): State<AppState>,
    user: AuthenticatedUser,
    Json(payload): Json<CreateCredentialRequest>,
) -> AppResult<(StatusCode, Json<CredentialDto>)> {
    let dto = create_credential_for_user(&state, &user, payload, None).await?;
    Ok((StatusCode::CREATED, Json(dto)))
}

pub(crate) async fn update_credential_for_user(
    state: &AppState,
    user: &AuthenticatedUser,
    credential_id: &str,
    payload: UpdateCredentialRequest,
    audit_suffix: Option<&str>,
) -> AppResult<CredentialDto> {
    let existing = fetch_credential_dto(state, credential_id, user).await?;
    if user.service_account.is_some() {
        user.require_write_permission()?;
    } else {
        require_vault_role(&state.db, &existing.vault_id, user, &["owner", "editor"]).await?;
    }

    let target_vault_id = payload
        .vault_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&existing.vault_id);

    if target_vault_id != existing.vault_id {
        require_vault_role(&state.db, target_vault_id, user, &["owner", "editor"]).await?;
    }

    let title = payload
        .title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&existing.title);
    if title.len() > 140 {
        return Err(AppError::BadRequest(
            "Il titolo non può superare 140 caratteri".to_string(),
        ));
    }

    let username = payload
        .username
        .as_deref()
        .map(str::trim)
        .unwrap_or(&existing.username);
    let url = payload
        .url
        .as_deref()
        .map(str::trim)
        .unwrap_or(&existing.url);
    let password = payload.password.as_deref().unwrap_or(&existing.password);
    let notes = payload
        .notes
        .as_deref()
        .map(str::trim)
        .unwrap_or(&existing.notes);
    let category = payload
        .category
        .as_deref()
        .map(normalize_category)
        .unwrap_or_else(|| existing.category.clone());
    let fields = match payload.fields.as_ref() {
        Some(raw_fields) => {
            let mut cleaned = clean_extra_fields(raw_fields);
            normalize_and_validate_totp_field(&mut cleaned)?;
            cleaned
        }
        None => existing.fields.clone(),
    };
    let custom_fields = match payload.custom_fields.as_ref() {
        Some(raw_fields) => clean_custom_fields(raw_fields)?,
        None => existing.custom_fields.clone(),
    };
    let favorite = payload.favorite.unwrap_or(existing.favorite);

    validate_credential_fields(&category, username, password, notes, &fields)?;

    let enc_password = state.crypto.encrypt(password)?;
    let enc_notes = state.crypto.encrypt(notes)?;
    let (extra_fields_ciphertext, extra_fields_nonce) =
        encrypt_extra_fields(&state.crypto, &fields)?;
    let (custom_fields_ciphertext, custom_fields_nonce) =
        encrypt_custom_fields(&state.crypto, &custom_fields)?;
    let now = Utc::now();

    sqlx::query(
        r#"
        UPDATE credentials
        SET vault_id = $1,
            title = $2,
            username = $3,
            url = $4,
            category = $5,
            password_ciphertext = $6,
            password_nonce = $7,
            notes_ciphertext = $8,
            notes_nonce = $9,
            extra_fields_ciphertext = $10,
            extra_fields_nonce = $11,
            custom_fields_ciphertext = $12,
            custom_fields_nonce = $13,
            favorite = $14,
            updated_by = $15,
            updated_at = $16
        WHERE id = $17
        "#,
    )
    .bind(target_vault_id)
    .bind(title)
    .bind(username)
    .bind(url)
    .bind(&category)
    .bind(&enc_password.ciphertext)
    .bind(&enc_password.nonce)
    .bind(&enc_notes.ciphertext)
    .bind(&enc_notes.nonce)
    .bind(&extra_fields_ciphertext)
    .bind(&extra_fields_nonce)
    .bind(&custom_fields_ciphertext)
    .bind(&custom_fields_nonce)
    .bind(favorite)
    .bind(&user.id)
    .bind(now)
    .bind(credential_id)
    .execute(&state.db)
    .await?;

    let details = append_audit_suffix(
        format!("Credenziale '{}' aggiornata", title),
        audit_suffix,
    );

    record_audit(
        &state.db,
        target_vault_id,
        Some(credential_id),
        user,
        "credential.updated",
        &details,
    )
    .await?;

    fetch_credential_dto(state, credential_id, user).await
}

pub async fn update_credential(
    State(state): State<AppState>,
    user: AuthenticatedUser,
    Path(credential_id): Path<String>,
    Json(payload): Json<UpdateCredentialRequest>,
) -> AppResult<Json<CredentialDto>> {
    let dto = update_credential_for_user(&state, &user, &credential_id, payload, None).await?;
    Ok(Json(dto))
}

pub(crate) async fn delete_credential_for_user(
    state: &AppState,
    user: &AuthenticatedUser,
    credential_id: &str,
    audit_suffix: Option<&str>,
) -> AppResult<()> {
    let existing = fetch_credential_dto(state, credential_id, user).await?;
    if user.service_account.is_some() {
        user.require_write_permission()?;
    } else {
        require_vault_role(&state.db, &existing.vault_id, user, &["owner", "editor"]).await?;
    }

    let mut tx = state.db.begin().await?;

    sqlx::query(
        r#"
        UPDATE service_accounts
        SET credential_ids = array_remove(credential_ids, $1)
        WHERE $1 = ANY(credential_ids)
        "#,
    )
    .bind(credential_id)
    .execute(&mut *tx)
    .await?;

    sqlx::query("DELETE FROM credentials WHERE id = $1")
        .bind(credential_id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;

    let details = append_audit_suffix(
        format!("Credenziale '{}' eliminata", existing.title),
        audit_suffix,
    );

    record_audit(
        &state.db,
        &existing.vault_id,
        Some(credential_id),
        user,
        "credential.deleted",
        &details,
    )
    .await?;

    Ok(())
}

pub async fn delete_credential(
    State(state): State<AppState>,
    user: AuthenticatedUser,
    Path(credential_id): Path<String>,
) -> AppResult<StatusCode> {
    delete_credential_for_user(&state, &user, &credential_id, None).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) fn normalize_and_validate_totp_field(
    fields: &mut BTreeMap<String, String>,
) -> AppResult<()> {
    if let Some(raw_totp) = fields.get("totp").cloned() {
        let normalized = crate::otp::normalize_totp_storage_value(&raw_totp)
            .map_err(AppError::BadRequest)?;
        fields.insert("totp".to_string(), normalized);
    }
    Ok(())
}

pub(crate) fn clean_extra_fields(fields: &BTreeMap<String, String>) -> BTreeMap<String, String> {
    fields
        .iter()
        .filter_map(|(k, v)| {
            let clean_key = k.trim();
            let clean_val = v.trim();
            if clean_key.is_empty() || clean_val.is_empty() {
                None
            } else {
                Some((clean_key.to_string(), clean_val.to_string()))
            }
        })
        .collect()
}

fn encrypt_json_blob<T: serde::Serialize + ?Sized>(
    crypto: &VaultCrypto,
    payload: &T,
    is_empty: bool,
    what: &str,
) -> AppResult<(String, String)> {
    if is_empty {
        return Ok((String::new(), String::new()));
    }
    let json = serde_json::to_string(payload)
        .map_err(|e| AppError::Internal(format!("Errore serializzazione {what}: {e}")))?;
    let encrypted = crypto.encrypt(&json)?;
    Ok((encrypted.ciphertext, encrypted.nonce))
}

pub(crate) fn encrypt_extra_fields(
    crypto: &VaultCrypto,
    fields: &BTreeMap<String, String>,
) -> AppResult<(String, String)> {
    encrypt_json_blob(crypto, fields, fields.is_empty(), "campi extra")
}

const MAX_CUSTOM_FIELDS: usize = 50;
const MAX_CUSTOM_FIELD_LABEL_LEN: usize = 100;
const MAX_CUSTOM_FIELD_VALUE_LEN: usize = 10_000;

/// Normalizza e valida i campi personalizzati tipizzati (stile Bitwarden).
pub(crate) fn clean_custom_fields(raw: &[CustomField]) -> AppResult<Vec<CustomField>> {
    if raw.len() > MAX_CUSTOM_FIELDS {
        return Err(AppError::BadRequest(format!(
            "Puoi aggiungere al massimo {MAX_CUSTOM_FIELDS} campi personalizzati"
        )));
    }

    let mut cleaned = Vec::with_capacity(raw.len());
    for field in raw {
        let label = field.label.trim();
        if label.is_empty() {
            return Err(AppError::BadRequest(
                "Ogni campo personalizzato deve avere un'etichetta".to_string(),
            ));
        }
        if label.chars().count() > MAX_CUSTOM_FIELD_LABEL_LEN {
            return Err(AppError::BadRequest(format!(
                "L'etichetta di un campo personalizzato non può superare {MAX_CUSTOM_FIELD_LABEL_LEN} caratteri"
            )));
        }
        if field.value.chars().count() > MAX_CUSTOM_FIELD_VALUE_LEN {
            return Err(AppError::BadRequest(format!(
                "Il valore di un campo personalizzato non può superare {MAX_CUSTOM_FIELD_VALUE_LEN} caratteri"
            )));
        }

        let (value, linked_id) = match field.field_type {
            CustomFieldType::Checkbox => {
                let raw = field.value.trim().to_lowercase();
                let normalized = if matches!(raw.as_str(), "true" | "1" | "yes" | "on") {
                    "true"
                } else {
                    "false"
                };
                (normalized.to_string(), None)
            }
            CustomFieldType::Linked => {
                let linked_id = field.linked_id.ok_or_else(|| {
                    AppError::BadRequest(
                        "Un campo collegato deve indicare il campo di origine (username, password o URL)"
                            .to_string(),
                    )
                })?;
                if !is_valid_linked_id(linked_id) {
                    return Err(AppError::BadRequest(
                        "Collegamento non valido: usa username (100), password (101) o URL (102)"
                            .to_string(),
                    ));
                }
                (String::new(), Some(linked_id))
            }
            CustomFieldType::Text | CustomFieldType::Hidden => {
                (field.value.trim().to_string(), None)
            }
        };
        cleaned.push(CustomField {
            field_type: field.field_type,
            label: label.to_string(),
            value,
            linked_id,
        });
    }
    Ok(cleaned)
}

pub(crate) fn encrypt_custom_fields(
    crypto: &VaultCrypto,
    fields: &[CustomField],
) -> AppResult<(String, String)> {
    encrypt_json_blob(crypto, fields, fields.is_empty(), "campi personalizzati")
}

pub(crate) fn validate_credential_fields(
    category: &str,
    username: &str,
    password: &str,
    notes: &str,
    fields: &BTreeMap<String, String>,
) -> AppResult<()> {
    match category {
        "passkey" => {
            let has_rp_id = fields
                .get("rp_id")
                .map(|v| !v.trim().is_empty())
                .unwrap_or(false);
            let has_credential_id = fields
                .get("credential_id")
                .map(|v| !v.trim().is_empty())
                .unwrap_or(false);
            let has_private_key = fields
                .get("private_key")
                .map(|v| !v.trim().is_empty())
                .unwrap_or(false);
            if password.is_empty() && !has_rp_id && !has_credential_id && !has_private_key {
                return Err(AppError::BadRequest(
                    "Inserisci almeno il Relying Party ID (RP ID), il Credential ID o la chiave privata della passkey".to_string(),
                ));
            }
        }
        "identity" => {
            let has_extra = fields
                .iter()
                .any(|(k, v)| k != "tags" && k != "totp" && !v.trim().is_empty());
            if username.trim().is_empty() && notes.trim().is_empty() && !has_extra {
                return Err(AppError::BadRequest(
                    "Inserisci almeno un dato dell'identità (es. nome, email, telefono, indirizzo o documento)".to_string(),
                ));
            }
        }
        "note" => {
            if notes.trim().is_empty() && password.is_empty() {
                return Err(AppError::BadRequest(
                    "Inserisci il contenuto della nota sicura".to_string(),
                ));
            }
        }
        "ssh" => {
            let has_private_key = fields
                .get("private_key")
                .map(|v| !v.trim().is_empty())
                .unwrap_or(false);
            if password.is_empty() && !has_private_key {
                return Err(AppError::BadRequest(
                    "Inserisci una password o una chiave privata SSH".to_string(),
                ));
            }
        }
        "api_key" => {
            if password.is_empty() {
                return Err(AppError::BadRequest(
                    "La chiave API / token non può essere vuota".to_string(),
                ));
            }
        }
        "oauth2_client" => {
            if username.trim().is_empty() && password.is_empty() {
                return Err(AppError::BadRequest(
                    "Inserisci almeno il Client ID o il Client Secret".to_string(),
                ));
            }
        }
        "card" => {
            if password.is_empty() {
                return Err(AppError::BadRequest(
                    "Il numero della carta non può essere vuoto".to_string(),
                ));
            }
        }
        "license" => {
            if password.is_empty() {
                return Err(AppError::BadRequest(
                    "La chiave di licenza non può essere vuota".to_string(),
                ));
            }
        }
        _ => {
            if password.is_empty() {
                return Err(AppError::BadRequest(
                    "La password non può essere vuota".to_string(),
                ));
            }
        }
    }
    Ok(())
}

pub(crate) const CREDENTIAL_CATEGORIES: &[&str] = &[
    "login",
    "passkey",
    "identity",
    "api_key",
    "oauth2_client",
    "database",
    "ssh",
    "card",
    "license",
    "note",
];

pub(crate) fn normalize_category(input: &str) -> String {
    let normalized = input.trim().to_lowercase();
    if CREDENTIAL_CATEGORIES.contains(&normalized.as_str()) {
        normalized
    } else {
        "login".to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_category_supports_all_known_and_defaults_unknown() {
        assert_eq!(normalize_category("LOGIN"), "login");
        assert_eq!(normalize_category("passkey"), "passkey");
        assert_eq!(normalize_category("IDENTITY"), "identity");
        assert_eq!(normalize_category(" api_key "), "api_key");
        assert_eq!(normalize_category("OAUTH2_CLIENT"), "oauth2_client");
        assert_eq!(normalize_category("database"), "database");
        assert_eq!(normalize_category("ssh"), "ssh");
        assert_eq!(normalize_category("card"), "card");
        assert_eq!(normalize_category("license"), "license");
        assert_eq!(normalize_category("note"), "note");
        assert_eq!(normalize_category("unknown"), "login");
    }

    #[test]
    fn clean_extra_fields_drops_empty_and_preserves_multiline() {
        let mut raw = BTreeMap::new();
        raw.insert(" port ".to_string(), " 5432 ".to_string());
        raw.insert("empty_val".to_string(), "   ".to_string());
        raw.insert("  ".to_string(), "ignored".to_string());
        raw.insert(
            "private_key".to_string(),
            "  -----BEGIN KEY-----\nline1\nline2\n-----END KEY-----  ".to_string(),
        );

        let cleaned = clean_extra_fields(&raw);
        assert_eq!(cleaned.len(), 2);
        assert_eq!(cleaned.get("port").map(String::as_str), Some("5432"));
        assert_eq!(
            cleaned.get("private_key").map(String::as_str),
            Some("-----BEGIN KEY-----\nline1\nline2\n-----END KEY-----")
        );
    }

    #[test]
    // Test fixtures only: the literals below are dummy values, not real credentials.
    fn validate_credential_fields_enforces_category_rules() {
        let empty_fields = BTreeMap::new();

        // login & database require password
        assert!(validate_credential_fields("login", "", "", "n", &empty_fields).is_err()); // codeql[trust/hard-coded-cryptographic-value]
        assert!(validate_credential_fields("login", "", "pw", "", &empty_fields).is_ok()); // codeql[trust/hard-coded-cryptographic-value]
        assert!(validate_credential_fields("database", "", "", "", &empty_fields).is_err()); // codeql[trust/hard-coded-cryptographic-value]
        assert!(validate_credential_fields("database", "", "dbpw", "", &empty_fields).is_ok()); // codeql[trust/hard-coded-cryptographic-value]

        // api_key, card, license require secret
        assert!(validate_credential_fields("api_key", "", "", "", &empty_fields).is_err()); // codeql[trust/hard-coded-cryptographic-value]
        assert!(validate_credential_fields("api_key", "", "sk_live_123", "", &empty_fields).is_ok()); // codeql[trust/hard-coded-cryptographic-value]

        // oauth2_client requires at least client_id (username) or client_secret (password)
        assert!(validate_credential_fields("oauth2_client", "  ", "", "", &empty_fields).is_err()); // codeql[trust/hard-coded-cryptographic-value]
        assert!(validate_credential_fields("oauth2_client", "client-123", "", "", &empty_fields).is_ok()); // codeql[trust/hard-coded-cryptographic-value]
        assert!(validate_credential_fields("oauth2_client", "", "secret-xyz", "", &empty_fields).is_ok()); // codeql[trust/hard-coded-cryptographic-value]
        assert!(validate_credential_fields("oauth2_client", "client-123", "secret-xyz", "", &empty_fields).is_ok()); // codeql[trust/hard-coded-cryptographic-value]
        assert!(validate_credential_fields("card", "", "", "", &empty_fields).is_err()); // codeql[trust/hard-coded-cryptographic-value]
        assert!(validate_credential_fields("card", "", "4242", "", &empty_fields).is_ok()); // codeql[trust/hard-coded-cryptographic-value]
        assert!(validate_credential_fields("license", "", "", "", &empty_fields).is_err()); // codeql[trust/hard-coded-cryptographic-value]
        assert!(validate_credential_fields("license", "", "XXXX-YYYY", "", &empty_fields).is_ok()); // codeql[trust/hard-coded-cryptographic-value]

        // note allows empty password when notes is non-empty
        assert!(validate_credential_fields("note", "", "", "   ", &empty_fields).is_err()); // codeql[trust/hard-coded-cryptographic-value]
        assert!(validate_credential_fields("note", "", "", "Codice Wi-Fi: 1234", &empty_fields).is_ok()); // codeql[trust/hard-coded-cryptographic-value]
        assert!(validate_credential_fields("note", "", "legacy-pw", "", &empty_fields).is_ok()); // codeql[trust/hard-coded-cryptographic-value]

        // ssh allows empty password if private_key is provided
        assert!(validate_credential_fields("ssh", "", "", "", &empty_fields).is_err()); // codeql[trust/hard-coded-cryptographic-value]
        let mut ssh_fields = BTreeMap::new();
        ssh_fields.insert("private_key".to_string(), "-----BEGIN OPENSSH PRIVATE KEY-----".to_string());
        assert!(validate_credential_fields("ssh", "", "", "", &ssh_fields).is_ok()); // codeql[trust/hard-coded-cryptographic-value]
        assert!(validate_credential_fields("ssh", "", "passphrase", "", &empty_fields).is_ok()); // codeql[trust/hard-coded-cryptographic-value]

        // passkey requires rp_id, credential_id, private_key, or password
        assert!(validate_credential_fields("passkey", "alice", "", "note", &empty_fields).is_err()); // codeql[trust/hard-coded-cryptographic-value]
        let mut pk_rp = BTreeMap::new();
        pk_rp.insert("rp_id".to_string(), "github.com".to_string());
        assert!(validate_credential_fields("passkey", "", "", "", &pk_rp).is_ok()); // codeql[trust/hard-coded-cryptographic-value]
        let mut pk_cid = BTreeMap::new();
        pk_cid.insert("credential_id".to_string(), "cred-123".to_string());
        assert!(validate_credential_fields("passkey", "", "", "", &pk_cid).is_ok()); // codeql[trust/hard-coded-cryptographic-value]
        let mut pk_key = BTreeMap::new();
        pk_key.insert("private_key".to_string(), "MIGHAgEAMBMGByqGSM49AgEG".to_string());
        assert!(validate_credential_fields("passkey", "", "", "", &pk_key).is_ok()); // codeql[trust/hard-coded-cryptographic-value]

        // identity requires username (email), notes, or any non-tag extra field
        assert!(validate_credential_fields("identity", "  ", "", "   ", &empty_fields).is_err()); // codeql[trust/hard-coded-cryptographic-value]
        let mut only_tags = BTreeMap::new();
        only_tags.insert("tags".to_string(), "personal".to_string());
        assert!(validate_credential_fields("identity", "", "", "", &only_tags).is_err()); // codeql[trust/hard-coded-cryptographic-value]
        assert!(validate_credential_fields("identity", "mario@acme.it", "", "", &empty_fields).is_ok()); // codeql[trust/hard-coded-cryptographic-value]
        assert!(validate_credential_fields("identity", "", "", "Dettagli documento", &empty_fields).is_ok()); // codeql[trust/hard-coded-cryptographic-value]
        let mut id_name = BTreeMap::new();
        id_name.insert("first_name".to_string(), "Mario".to_string());
        assert!(validate_credential_fields("identity", "", "", "", &id_name).is_ok()); // codeql[trust/hard-coded-cryptographic-value]
    }

    #[test]
    fn clean_custom_fields_normalizes_and_validates() {
        let raw = vec![
            CustomField {
                field_type: CustomFieldType::Text,
                label: "  Domanda di sicurezza ".to_string(),
                value: "  colore preferito  ".to_string(),
                linked_id: None,
            },
            CustomField {
                field_type: CustomFieldType::Hidden,
                label: "PIN".to_string(),
                value: "1234".to_string(),
                linked_id: None,
            },
            CustomField {
                field_type: CustomFieldType::Checkbox,
                label: "Ricorda email".to_string(),
                value: "TRUE".to_string(),
                linked_id: None,
            },
            CustomField {
                field_type: CustomFieldType::Checkbox,
                label: "Accetta termini".to_string(),
                value: "".to_string(),
                linked_id: None,
            },
            CustomField {
                field_type: CustomFieldType::Linked,
                label: "Username alternativo".to_string(),
                value: "ignorato".to_string(),
                linked_id: Some(crate::models::LINKED_ID_USERNAME),
            },
        ];

        let cleaned = clean_custom_fields(&raw).unwrap();
        assert_eq!(cleaned.len(), 5);
        assert_eq!(cleaned[0].label, "Domanda di sicurezza");
        assert_eq!(cleaned[0].value, "colore preferito");
        assert_eq!(cleaned[2].value, "true");
        assert_eq!(cleaned[3].value, "false");
        assert_eq!(cleaned[4].value, "");
        assert_eq!(cleaned[4].linked_id, Some(100));

        // etichetta vuota -> errore
        let bad_label = vec![CustomField {
            field_type: CustomFieldType::Text,
            label: "   ".to_string(),
            value: "x".to_string(),
            linked_id: None,
        }];
        assert!(clean_custom_fields(&bad_label).is_err());

        // linked_id non valido -> errore
        let bad_linked_id = vec![CustomField {
            field_type: CustomFieldType::Linked,
            label: "Campo".to_string(),
            value: String::new(),
            linked_id: Some(999),
        }];
        assert!(clean_custom_fields(&bad_linked_id).is_err());

        // troppi campi -> errore
        let too_many = (0..51)
            .map(|i| CustomField {
                field_type: CustomFieldType::Text,
                label: format!("campo {i}"),
                value: String::new(),
                linked_id: None,
            })
            .collect::<Vec<_>>();
        assert!(clean_custom_fields(&too_many).is_err());
    }
}
