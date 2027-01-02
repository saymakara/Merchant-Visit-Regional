-- REGIONAL PORTAL ONLY. Undo of SQL 24: the 17 names in capital letters again.
-- Only the names change: codes, points, units and records stay as they are.
do $$
declare n int;
begin
  with v(code, was, now_) as (values
    ('MV_HO_REG_ARRANGE_SCHEDULE_STAFF_JOIN_BO', 'Arrange Schedule Staff Join Booth', 'ARRANGE SCHEDULE STAFF JOIN BOOTH'),
    ('MV_HO_REG_ASSIST_WITH_CREDIT_CARD_APPLIC', 'Assist With Credit Card Application Signing For Another Team', 'ASSIST WITH CREDIT CARD APPLICATION SIGNING FOR ANOTHER TEAM'),
    ('MV_HO_REG_CONTROL_QR_PENDING_REPORT_PER', 'Control QR Pending Report (Per Day)', 'CONTROL QR PENDING REPORT (PER DAY)'),
    ('MV_HO_REG_DAILY_SUPPORT_SUBORDINATE_BRAN', 'Daily Support Subordinate Branch Staff POS', 'DAILY SUPPORT SUBORDINATE BRANCH STAFF POS'),
    ('MV_HO_REG_FOLLOW_UP_REVIEW_USER_MMP_QUAT', 'Follow Up Review User MMP Quarterly Progressive (Weekly)', 'FOLLOW UP REVIEW USER MMP QUATERLY PROGRESSIVE (WEEKLY)'),
    ('MV_HO_REG_GENERATE_REVIEW_USER_MMP_QUATE', 'Generate Review User MMP Quarterly', 'GENERATE REVIEW USER MMP QUATERLY'),
    ('MV_HO_REG_GIANT_QR_PREPARED_FOR_SENDING', 'Giant QR Prepared For Sending To The Province', 'GIANT QR PREPARED FOR SENDING TO THE PROVINCE'),
    ('MV_HO_REG_GIANT_QR_PRINTING_OR_COLLECT_G', 'Giant QR Printing Or Collect Giant QR From Channel', 'GIANT QR PRINTING OR COLLECT GIANT QR FROM CHANNEL'),
    ('MV_HO_REG_PREPARE_POS_SEND_TO_HUB_PROVIN', 'Prepare POS Send To Hub/Province & Pick Up POS Machine From Provincial Hub', 'PREPARE POS SEND TO HUB/PROVINCE & PICK UP ABA POS MACHINE FROM PROVINCIAL HUB'),
    ('MV_HO_REG_PREPARE_SB_SEND_TO_HUB_PROVINC', 'Prepare SB Send To Hub/Province & Pick Up SB Machine From Provincial Hub', 'PREPARE SB SEND TO HUB/PROVINCE & PICK UP ABA SB MACHINE FROM PROVINCIAL HUB'),
    ('MV_HO_REG_PREPARE_STOCK', 'Prepare Stock', 'PREPARE STOCK'),
    ('MV_HO_REG_PREPARE_COLLECT_PROCESS_AND_SU', 'Prepare/Collect/Process And Submit Allowance', 'PREPARE/COLLECT/PROCESS and SUBMIT ALLOWANCE'),
    ('MV_HO_REG_PREPARE_FULFILL_CREDIT_CARD_FO', 'Prepare/Fulfill Credit Card Forms', 'PREPARE/FULFILL CREDIT CARD FORMS'),
    ('MV_HO_REG_PROCESS_MAINTENANCE_QR_A2A', 'Process Maintenance QR A2A', 'PROCESS MAINTENANCE QR A2A'),
    ('MV_HO_REG_PROCESS_REQUEST_DESIGNED_WEDDI', 'Process Request Designed Wedding QR', 'PROCESS REQUEST DESIGNED WEDDING QR'),
    ('MV_HO_REG_RE_ACTIVATE_DE_ACTIVATE_AND_MO', 'Re-Activate / De-Activate And Modify User/Role MMP (Per User)', 'RE-ACTIVATE / DE-ACTIVATE AND MODIFY USER/ROLE MMP (PER USER)'),
    ('MV_HO_REG_UPDATE_EXPENSE', 'Update Expense', 'UPDATE EXPENSE')),
  u as (update public.kpi_point_rules r set sub_category = v.now_ from v where r.code = v.code and r.sub_category = v.was returning r.code, v.was, v.now_),
  l as (insert into public.audit_logs (title, detail, branch_id, action, target, status)
        select 'KPI Task Renamed', u.was || ' → ' || u.now_, '100', 'KPI_RULE_SAVE', u.code, 'Success' from u returning 1)
  select count(*) into n from l;
  if n <> 17 then raise exception 'Undo SQL 24: % of 17 tasks match. Nothing was changed.', n; end if;
  perform app.kpi_cache_reset();
  update app.page_copy set built_at = 'epoch';
end $$;
