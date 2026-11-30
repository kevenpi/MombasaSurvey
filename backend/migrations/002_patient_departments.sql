ALTER TABLE patient_feedback RENAME COLUMN department TO departments;
ALTER TABLE patient_feedback
  ALTER COLUMN departments TYPE text[] USING ARRAY[departments::text],
  ADD CONSTRAINT patient_departments_required CHECK (cardinality(departments) > 0);
