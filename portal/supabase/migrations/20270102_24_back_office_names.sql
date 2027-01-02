-- REGIONAL PORTAL ONLY. SQL 24 (2 Jan 2027): the 17 Regional Back Office task names in normal text instead of capital letters.
-- Only the names change: codes, points, units and records stay as they are.
do $$
declare n int;
begin
  with v(code, was, now_) as (values
    ('MV_HO_REG_ARRANGE_SCHEDULE_STAFF_JOIN_BO', 'ARRANGE SCHEDULE STAFF JOIN BOOTH', 'Arrange Schedule Staff Join Booth'),
    ('MV_HO_REG_ASSIST_WITH_CREDIT_CARD_APPLIC', 'ASSIST WITH CREDIT CARD APPLICATION SIGNING FOR ANOTHER TEAM', 'Assist With Credit Card Application Signing For Another Team'),
    ('MV_HO_REG_CONTROL_QR_PENDING_REPORT_PER', 'CONTROL QR PENDING REPORT (PER DAY)', 'Control QR Pending Report (Per Day)'),
    ('MV_HO_REG_DAILY_SUPPORT_SUBORDINATE_BRAN', 'DAILY SUPPORT SUBORDINATE BRANCH STAFF POS', 'Daily Support Subordinate Branch Staff POS'),
    ('MV_HO_REG_FOLLOW_UP_REVIEW_USER_MMP_QUAT', 'FOLLOW UP REVIEW USER MMP QUATERLY PROGRESSIVE (WEEKLY)', 'Follow Up Review User MMP Quarterly Progressive (Weekly)'),
    ('MV_HO_REG_GENERATE_REVIEW_USER_MMP_QUATE', 'GENERATE REVIEW USER MMP QUATERLY', 'Generate Review User MMP Quarterly'),
    ('MV_HO_REG_GIANT_QR_PREPARED_FOR_SENDING', 'GIANT QR PREPARED FOR SENDING TO THE PROVINCE', 'Giant QR Prepared For Sending To The Province'),
    ('MV_HO_REG_GIANT_QR_PRINTING_OR_COLLECT_G', 'GIANT QR PRINTING OR COLLECT GIANT QR FROM CHANNEL', 'Giant QR Printing Or Collect Giant QR From Channel'),
    ('MV_HO_REG_PREPARE_POS_SEND_TO_HUB_PROVIN', 'PREPARE POS SEND TO HUB/PROVINCE & PICK UP ABA POS MACHINE FROM PROVINCIAL HUB', 'Prepare POS Send To Hub/Province & Pick Up POS Machine From Provincial Hub'),
    ('MV_HO_REG_PREPARE_SB_SEND_TO_HUB_PROVINC', 'PREPARE SB SEND TO HUB/PROVINCE & PICK UP ABA SB MACHINE FROM PROVINCIAL HUB', 'Prepare SB Send To Hub/Province & Pick Up SB Machine From Provincial Hub'),
    ('MV_HO_REG_PREPARE_STOCK', 'PREPARE STOCK', 'Prepare Stock'),
    ('MV_HO_REG_PREPARE_COLLECT_PROCESS_AND_SU', 'PREPARE/COLLECT/PROCESS and SUBMIT ALLOWANCE', 'Prepare/Collect/Process And Submit Allowance'),
    ('MV_HO_REG_PREPARE_FULFILL_CREDIT_CARD_FO', 'PREPARE/FULFILL CREDIT CARD FORMS', 'Prepare/Fulfill Credit Card Forms'),
    ('MV_HO_REG_PROCESS_MAINTENANCE_QR_A2A', 'PROCESS MAINTENANCE QR A2A', 'Process Maintenance QR A2A'),
    ('MV_HO_REG_PROCESS_REQUEST_DESIGNED_WEDDI', 'PROCESS REQUEST DESIGNED WEDDING QR', 'Process Request Designed Wedding QR'),
    ('MV_HO_REG_RE_ACTIVATE_DE_ACTIVATE_AND_MO', 'RE-ACTIVATE / DE-ACTIVATE AND MODIFY USER/ROLE MMP (PER USER)', 'Re-Activate / De-Activate And Modify User/Role MMP (Per User)'),
    ('MV_HO_REG_UPDATE_EXPENSE', 'UPDATE EXPENSE', 'Update Expense')),
  u as (update public.kpi_point_rules r set sub_category = v.now_ from v where r.code = v.code and r.sub_category = v.was returning r.code, v.was, v.now_),
  l as (insert into public.audit_logs (title, detail, branch_id, action, target, status)
        select 'KPI Task Renamed', u.was || ' → ' || u.now_, '100', 'KPI_RULE_SAVE', u.code, 'Success' from u returning 1)
  select count(*) into n from l;
  if n <> 17 then raise exception 'SQL 24: % of 17 tasks match. Nothing was changed.', n; end if;
  perform app.kpi_cache_reset();
  update app.page_copy set built_at = 'epoch';
end $$;
