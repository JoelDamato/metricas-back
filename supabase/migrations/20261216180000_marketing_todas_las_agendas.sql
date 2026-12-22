-- SOL-261216-56 (16-12-2026, pedido de Jota): Marketing tiene que mostrar las mismas agendas que
-- Agendas Totales y después poder filtrar por origen.
-- Antes: kpi_marketing_diario leía leads_raw y descartaba los leads sin origen_actual, y no veía
-- las agendas de webinar que sólo tienen fecha_llamada (oct 147 vs 122, nov 147 vs 83, dic 116 vs 83).
-- Ahora: los conteos de agendas salen de agenda_metricas_leads (la misma base que agenda_totales_base),
-- los sin origen aparecen como 'Sin origen' y "reuniones_agendadas" cuenta agendo = 'Agendo' igual que
-- total_agendados. Cash, facturación y ventas (comprobantes) no cambian: siguen tomando el origen
-- del lead vinculado y descartan los comprobantes sin origen.
-- Volver atrás: re-aplicar la definición anterior (lead_norm desde lead_source y count(l.*) AS reuniones_agendadas).
begin;
create or replace view public.kpi_marketing_diario as
WITH lead_source AS (
         SELECT l_1.id,
            l_1.ghlid,
            l_1.last_edited_time,
            l_1.created_time,
            l_1.fecha_agenda,
            l_1.aplica,
            l_1.agendo,
            l_1.call_confirm,
            l_1.llamada_cc,
            l_1.llamada_meg,
            l_1.cc_whatsapp,
            NULLIF(btrim(l_1.origen_actual), ''::text) AS marketing_origin
           FROM leads_raw l_1
          WHERE (NULLIF(btrim(l_1.origen_actual), ''::text) IS NOT NULL)
        ), lead_origin_by_ghl AS (
         SELECT DISTINCT ON ((lower(btrim(l_1.ghlid)))) lower(btrim(l_1.ghlid)) AS ghlid_key,
            l_1.marketing_origin
           FROM lead_source l_1
          WHERE ((NULLIF(btrim(l_1.ghlid), ''::text) IS NOT NULL) AND (l_1.marketing_origin IS NOT NULL))
          ORDER BY (lower(btrim(l_1.ghlid))), l_1.last_edited_time DESC NULLS LAST, l_1.created_time DESC NULLS LAST
        ), lead_agenda AS (
         -- Misma base que Agendas Totales (agenda_totales_base): agenda_metricas_leads completa la
         -- fecha de los agendados de webinar con fecha_llamada, y los sin origen_actual van como 'Sin origen'.
         SELECT a.id,
            a.fecha_agenda,
            a.aplica,
            a.agendo,
            a.call_confirm,
            a.llamada_cc,
            a.llamada_meg,
            a.cc_whatsapp,
            COALESCE(NULLIF(btrim(a.origen_actual), ''::text), 'Sin origen'::text) AS marketing_origin
           FROM agenda_metricas_leads a
        ), lead_norm AS (
         SELECT l_1.id,
            l_1.aplica,
            l_1.agendo,
            l_1.call_confirm,
            l_1.llamada_cc,
            l_1.llamada_meg,
            l_1.cc_whatsapp,
            date(l_1.fecha_agenda) AS fecha_agenda_date,
                CASE
                    WHEN (l_1.marketing_origin ~~* 'Postulación MEG - %'::text) THEN
                    CASE
                        WHEN (split_part(l_1.marketing_origin, ' - '::text, 2) ~~* '%VSL%'::text) THEN 'VSL'::text
                        WHEN (split_part(l_1.marketing_origin, ' - '::text, 2) ~~* '%ORG%'::text) THEN 'ORG'::text
                        WHEN (split_part(l_1.marketing_origin, ' - '::text, 2) ~~* '%APSET%'::text) THEN 'APSET'::text
                        ELSE split_part(l_1.marketing_origin, ' - '::text, 2)
                    END
                    ELSE l_1.marketing_origin
                END AS origen_norm
           FROM lead_agenda l_1
          WHERE (l_1.fecha_agenda IS NOT NULL)
        ), comp_source AS (
         SELECT c.f_acreditacion,
            c.fecha_de_agendamiento,
            c.producto_format,
            c.cash_collected,
            c.facturacion,
            c.tipo,
            c.estado_cc,
            NULLIF(btrim(lo.marketing_origin), ''::text) AS marketing_origin
           FROM (comprobantes_cash_metricas c
             LEFT JOIN lead_origin_by_ghl lo ON ((lo.ghlid_key = lower(btrim(c.ghlid)))))
        ), comp_norm AS (
         SELECT c.producto_format,
            c.cash_collected,
            c.facturacion,
            c.tipo,
            c.estado_cc,
            date(c.f_acreditacion) AS fecha_acred_date,
            date(c.fecha_de_agendamiento) AS fecha_agendamiento_date,
                CASE
                    WHEN (c.marketing_origin ~~* 'Postulación MEG - %'::text) THEN
                    CASE
                        WHEN (split_part(c.marketing_origin, ' - '::text, 2) ~~* '%VSL%'::text) THEN 'VSL'::text
                        WHEN (split_part(c.marketing_origin, ' - '::text, 2) ~~* '%ORG%'::text) THEN 'ORG'::text
                        WHEN (split_part(c.marketing_origin, ' - '::text, 2) ~~* '%APSET%'::text) THEN 'APSET'::text
                        ELSE split_part(c.marketing_origin, ' - '::text, 2)
                    END
                    ELSE c.marketing_origin
                END AS origen_norm
           FROM comp_source c
          WHERE (c.marketing_origin IS NOT NULL)
        ), fechas AS (
         SELECT DISTINCT lead_norm.fecha_agenda_date AS fecha
           FROM lead_norm
        ), origenes AS (
         SELECT lead_norm.origen_norm AS origen
           FROM lead_norm
        UNION
         SELECT comp_norm.origen_norm AS origen
           FROM comp_norm
        ), esqueleto AS (
         SELECT f.fecha,
            o.origen
           FROM (fechas f
             CROSS JOIN origenes o)
        )
 SELECT e.fecha,
    e.origen,
    count(l.*) FILTER (WHERE (l.agendo = 'Agendo'::text)) AS reuniones_agendadas,
    count(l.*) FILTER (WHERE (l.aplica = 'Aplica'::text)) AS agendas_aplicables,
    COALESCE(cc.cash_collected_total, (0)::numeric) AS cash_collected,
    COALESCE(fact.facturacion_total, (0)::numeric) AS facturacion,
    count(l.*) AS aplicaciones_formulario,
    count(l.*) FILTER (WHERE (l.aplica = 'Aplica'::text)) AS aplicaciones_aplicables_ghl,
    count(l.*) FILTER (WHERE ((l.agendo = 'Agendo'::text) AND (l.aplica = 'Aplica'::text) AND ((l.call_confirm = 'Exitoso'::text) OR (l.llamada_cc = 'Exitoso'::text)))) AS leads_contactados_cc,
    count(l.*) FILTER (WHERE ((l.agendo = 'Agendo'::text) AND (l.aplica = 'Aplica'::text) AND ((l.call_confirm = 'Exitoso'::text) OR (l.llamada_cc = 'Exitoso'::text)))) AS call_confirmer_exitosos,
    count(l.*) FILTER (WHERE ((l.agendo = 'Agendo'::text) AND (l.aplica = 'Aplica'::text) AND ((l.call_confirm = 'Exitoso'::text) OR (l.llamada_cc = 'Exitoso'::text)) AND (l.llamada_meg = 'Efectuada'::text))) AS llamadas_venta_asistidas_cce,
    COALESCE(vce.ventas_cce, (0)::bigint) AS ventas_cce,
    count(l.*) FILTER (WHERE ((l.agendo = 'Agendo'::text) AND (l.aplica = 'Aplica'::text) AND ((l.call_confirm IS NULL) OR (btrim(l.call_confirm) = ''::text) OR (lower(btrim(l.call_confirm)) <> 'exitoso'::text)) AND ((l.cc_whatsapp IS NULL) OR (btrim(l.cc_whatsapp) = ''::text) OR (lower(btrim(l.cc_whatsapp)) <> 'exitoso'::text)))) AS aplicaciones_no_calificaban_cc,
    count(l.*) FILTER (WHERE ((l.agendo = 'Agendo'::text) AND (l.aplica = 'Aplica'::text) AND ((l.call_confirm IS NULL) OR (btrim(l.call_confirm) = ''::text) OR (lower(btrim(l.call_confirm)) <> 'exitoso'::text)) AND ((l.cc_whatsapp IS NULL) OR (btrim(l.cc_whatsapp) = ''::text) OR (lower(btrim(l.cc_whatsapp)) <> 'exitoso'::text)) AND (l.llamada_meg = 'Efectuada'::text))) AS llamadas_venta_asistidas_ccne,
    COALESCE(vne.ventas_ccne, (0)::bigint) AS ventas_ccne,
    COALESCE(vtas.ventas_totales, (0)::bigint) AS ventas_totales,
        CASE
            WHEN ((count(l.*) FILTER (WHERE ((l.agendo = 'Agendo'::text) AND (l.aplica = 'Aplica'::text) AND ((l.call_confirm = 'Exitoso'::text) OR (l.llamada_cc = 'Exitoso'::text)) AND (l.llamada_meg = 'Efectuada'::text))) + count(l.*) FILTER (WHERE ((l.agendo = 'Agendo'::text) AND (l.aplica = 'Aplica'::text) AND ((l.call_confirm IS NULL) OR (btrim(l.call_confirm) = ''::text) OR (lower(btrim(l.call_confirm)) <> 'exitoso'::text)) AND ((l.cc_whatsapp IS NULL) OR (btrim(l.cc_whatsapp) = ''::text) OR (lower(btrim(l.cc_whatsapp)) <> 'exitoso'::text)) AND (l.llamada_meg = 'Efectuada'::text)))) = 0) THEN (0)::numeric
            ELSE (COALESCE((vtas.ventas_totales)::numeric, (0)::numeric) / ((count(l.*) FILTER (WHERE ((l.agendo = 'Agendo'::text) AND (l.aplica = 'Aplica'::text) AND ((l.call_confirm = 'Exitoso'::text) OR (l.llamada_cc = 'Exitoso'::text)) AND (l.llamada_meg = 'Efectuada'::text))) + count(l.*) FILTER (WHERE ((l.agendo = 'Agendo'::text) AND (l.aplica = 'Aplica'::text) AND ((l.call_confirm IS NULL) OR (btrim(l.call_confirm) = ''::text) OR (lower(btrim(l.call_confirm)) <> 'exitoso'::text)) AND ((l.cc_whatsapp IS NULL) OR (btrim(l.cc_whatsapp) = ''::text) OR (lower(btrim(l.cc_whatsapp)) <> 'exitoso'::text)) AND (l.llamada_meg = 'Efectuada'::text)))))::numeric)
        END AS tasa_de_cierre
   FROM ((((((esqueleto e
     LEFT JOIN lead_norm l ON (((l.fecha_agenda_date = e.fecha) AND (l.origen_norm = e.origen))))
     LEFT JOIN ( SELECT comp_norm.fecha_acred_date,
            comp_norm.origen_norm AS origen,
            sum(comp_norm.cash_collected) AS cash_collected_total
           FROM comp_norm
          WHERE ((upper(COALESCE(comp_norm.producto_format, ''::text)) <> 'CLUB'::text) AND (comp_norm.fecha_acred_date IS NOT NULL))
          GROUP BY comp_norm.fecha_acred_date, comp_norm.origen_norm) cc ON (((e.fecha = cc.fecha_acred_date) AND (e.origen = cc.origen))))
     LEFT JOIN ( SELECT comp_norm.fecha_acred_date,
            comp_norm.origen_norm AS origen,
            sum(comp_norm.facturacion) AS facturacion_total
           FROM comp_norm
          WHERE ((upper(COALESCE(comp_norm.producto_format, ''::text)) <> 'CLUB'::text) AND (comp_norm.fecha_acred_date IS NOT NULL))
          GROUP BY comp_norm.fecha_acred_date, comp_norm.origen_norm) fact ON (((e.fecha = fact.fecha_acred_date) AND (e.origen = fact.origen))))
     LEFT JOIN ( SELECT comp_norm.fecha_agendamiento_date,
            comp_norm.origen_norm AS origen,
            count(*) AS ventas_totales
           FROM comp_norm
          WHERE ((comp_norm.fecha_agendamiento_date IS NOT NULL) AND (lower(COALESCE(comp_norm.tipo, ''::text)) = 'venta'::text) AND (NULLIF(btrim(comp_norm.producto_format), ''::text) IS NOT NULL) AND (lower(btrim(comp_norm.producto_format)) <> 'empty'::text) AND (lower(btrim(comp_norm.producto_format)) !~~ '%club%'::text))
          GROUP BY comp_norm.fecha_agendamiento_date, comp_norm.origen_norm) vtas ON (((e.fecha = vtas.fecha_agendamiento_date) AND (e.origen = vtas.origen))))
     LEFT JOIN ( SELECT comp_norm.fecha_agendamiento_date,
            comp_norm.origen_norm AS origen,
            count(*) AS ventas_cce
           FROM comp_norm
          WHERE ((comp_norm.fecha_agendamiento_date IS NOT NULL) AND (lower(COALESCE(comp_norm.tipo, ''::text)) = 'venta'::text) AND (NULLIF(btrim(comp_norm.producto_format), ''::text) IS NOT NULL) AND (lower(btrim(comp_norm.producto_format)) <> 'empty'::text) AND (lower(btrim(comp_norm.producto_format)) !~~ '%club%'::text) AND (comp_norm.estado_cc = 'Exitoso'::text))
          GROUP BY comp_norm.fecha_agendamiento_date, comp_norm.origen_norm) vce ON (((e.fecha = vce.fecha_agendamiento_date) AND (e.origen = vce.origen))))
     LEFT JOIN ( SELECT comp_norm.fecha_agendamiento_date,
            comp_norm.origen_norm AS origen,
            count(*) AS ventas_ccne
           FROM comp_norm
          WHERE ((comp_norm.fecha_agendamiento_date IS NOT NULL) AND (lower(COALESCE(comp_norm.tipo, ''::text)) = 'venta'::text) AND (NULLIF(btrim(comp_norm.producto_format), ''::text) IS NOT NULL) AND (lower(btrim(comp_norm.producto_format)) <> 'empty'::text) AND (lower(btrim(comp_norm.producto_format)) !~~ '%club%'::text) AND (comp_norm.estado_cc = 'No exitoso'::text))
          GROUP BY comp_norm.fecha_agendamiento_date, comp_norm.origen_norm) vne ON (((e.fecha = vne.fecha_agendamiento_date) AND (e.origen = vne.origen))))
  GROUP BY e.fecha, e.origen, cc.cash_collected_total, fact.facturacion_total, vtas.ventas_totales, vce.ventas_cce, vne.ventas_ccne
  ORDER BY e.fecha DESC, e.origen;
revoke all on public.kpi_marketing_diario from public, anon, authenticated;
grant select on public.kpi_marketing_diario to service_role;
commit;
