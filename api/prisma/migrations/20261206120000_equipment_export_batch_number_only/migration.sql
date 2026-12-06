-- Equipment lists now export the BATCH NUMBER only (no name, no "#"): switch every stored
-- template transform of kind 'objectListJoin' to the new 'objectListNumbers'. Reports keep
-- their own copy of each row, so no report data changes; only how a template renders it.
UPDATE "Template" t
SET "definitionJson" = jsonb_set(
  t."definitionJson",
  '{transforms}',
  (
    SELECT jsonb_object_agg(
      e.key,
      CASE
        WHEN e.value ->> 'kind' = 'objectListJoin'
          THEN jsonb_build_object(
            'kind', 'objectListNumbers',
            'separator', COALESCE(e.value -> 'separator', to_jsonb(', '::text))
          )
        ELSE e.value
      END
    )
    FROM jsonb_each(t."definitionJson" -> 'transforms') AS e
  )
)
WHERE jsonb_typeof(t."definitionJson" -> 'transforms') = 'object'
  AND EXISTS (
    SELECT 1
    FROM jsonb_each(t."definitionJson" -> 'transforms') AS x
    WHERE x.value ->> 'kind' = 'objectListJoin'
  );
