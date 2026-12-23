-- Regional (23 Dec 2026): POS Battery Replacement and Sound Box Maintenance had no location in the portal, so "Distance from
-- branch" showed a dash. The staff did record it: the app (up to 4.16.26) did not send it for these two forms. The location is
-- taken from the portal's own copy of the same Sheet row. Only empty locations are filled; nothing else of a record changes.
-- Safe to run more than once (run it again after the app is updated, for the entries sent in between).
update public.field_events f
   set latitude = x.lat, longitude = x.lng
  from (select c.record_id, c.row_no, (c.cells->>'Latitude')::double precision as lat, (c.cells->>'Longitude')::double precision as lng
          from public.sheet_row_copy c
         where c.tab in ('POS Battery Replacement', 'Sound Box Maintenance')
           and case when c.cells->>'Latitude' ~ '^\d{1,3}(\.\d+)?$' and c.cells->>'Longitude' ~ '^\d{1,3}(\.\d+)?$'
                    then (c.cells->>'Latitude')::double precision between 9 and 15 and (c.cells->>'Longitude')::double precision between 102 and 108
                    else false end) x
 where f.source_record_id = x.record_id and f.unit_no = x.row_no
   and f.kind in ('BATTERY', 'SB_MAINT', 'SB_RETURN') and f.latitude is null and f.longitude is null;
