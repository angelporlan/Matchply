import { sql } from 'drizzle-orm';
import type { db } from '@/db';

/** Keep IDs and move the whole ownership graph in one statement. Composite
 * foreign keys see the final owners at the end of this statement, so no
 * intermediate contact/thread/offer ownership is exposed or left invalid. */
export async function transferGuestCrm(tx: Pick<typeof db, 'execute'>, guestId: string, userId: string) {
  await tx.execute(sql`
    with memberships as (
      insert into user_company ("userId", "companyId", "isFavorite", "createdAt")
      select ${userId}::uuid, "companyId", "isFavorite", "createdAt"
      from user_company where "userId" = ${guestId}::uuid
      on conflict ("userId", "companyId") do update
      set "isFavorite" = user_company."isFavorite" or excluded."isFavorite"
      returning "companyId"
    ), offers as (
      update job_offer set "userId" = ${userId}::uuid where "userId" = ${guestId}::uuid returning id
    ), exports as (
      update cv_export set "userId" = ${userId}::uuid where "userId" = ${guestId}::uuid returning id
    ), application_events as (
      update application_event set "userId" = ${userId}::uuid where "userId" = ${guestId}::uuid returning id
    ), saved_forms as (
      update application_form set "userId" = ${userId}::uuid where "userId" = ${guestId}::uuid returning "offerId"
    ), remembered_answers as (
      update application_answer as guest_answer set "userId" = ${userId}::uuid
      where guest_answer."userId" = ${guestId}::uuid and not exists (
        select 1 from application_answer as existing
        where existing."userId" = ${userId}::uuid and existing."questionKey" = guest_answer."questionKey"
      )
      returning id
    ), evidence as (
      update profile_evidence set "userId" = ${userId}::uuid where "userId" = ${guestId}::uuid returning id
    ), contacts as (
      update person set "userId" = ${userId}::uuid where "userId" = ${guestId}::uuid returning id
    ), avatars as (
      update person_avatar set "userId" = ${userId}::uuid where "userId" = ${guestId}::uuid returning "personId"
    ), company_links as (
      update person_company set "userId" = ${userId}::uuid where "userId" = ${guestId}::uuid returning "personId"
    ), offer_links as (
      update person_offer set "userId" = ${userId}::uuid where "userId" = ${guestId}::uuid returning "personId"
    ), threads as (
      update person_thread set "userId" = ${userId}::uuid where "userId" = ${guestId}::uuid returning id
    ), imports as (
      update person_import set "userId" = ${userId}::uuid where "userId" = ${guestId}::uuid returning id
    ), messages as (
      update person_message set "userId" = ${userId}::uuid where "userId" = ${guestId}::uuid returning id
    ), advice as (
      update person_ai_result set "userId" = ${userId}::uuid where "userId" = ${guestId}::uuid returning id
    ), notes as (
      update company_note set "userId" = ${userId}::uuid where "userId" = ${guestId}::uuid returning id
    ), views as (
      update application_view as source set
        "userId" = ${userId}::uuid,
        name = case when exists (
          select 1 from application_view as destination where destination."userId" = ${userId}::uuid
          and destination.entity = source.entity and destination.name = source.name
        ) then left(source.name, 40) || ' (try ' || left(source.id::text, 8) || ')' else source.name end,
        "isDefault" = source."isDefault" and not exists (
          select 1 from application_view as destination where destination."userId" = ${userId}::uuid
          and destination.entity = source.entity and destination."isDefault"
        )
      where source."userId" = ${guestId}::uuid returning id
    ), searches as (
      update radar_search set "userId" = ${userId}::uuid where "userId" = ${guestId}::uuid returning id
    ), shared_listings as (
      update radar_result as member set "itemId" = existing.id
      from radar_item guest_item join radar_item existing on existing.identity = guest_item.identity
      where guest_item."userId" = ${guestId}::uuid and existing."userId" = ${userId}::uuid
        and member."itemId" = guest_item.id returning member."seriesId"
    ), listings as (
      update radar_item as guest_item set "userId" = ${userId}::uuid
      where guest_item."userId" = ${guestId}::uuid and not exists (
        select 1 from radar_item as existing
        where existing."userId" = ${userId}::uuid and existing.identity = guest_item.identity
      ) returning id
    ), jobs as (
      update ai_job set "userId" = ${userId}::uuid,
        "initiatedByUserId" = case when "initiatedByUserId" = ${guestId}::uuid then ${userId}::uuid else "initiatedByUserId" end
      where "userId" = ${guestId}::uuid returning id
    )
    select count(*) from contacts
  `);
}
