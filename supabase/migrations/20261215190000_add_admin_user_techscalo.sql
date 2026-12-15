-- Cuenta admin (rol total + gestión de usuarios) para techscalo@gmail.com.
-- Idempotente: si el usuario ya existe, lo reactiva y le restituye rol y acceso.
INSERT INTO public.metricas_usuarios (email, nombre, role, password_hash, activo, access_config)
VALUES (
  'techscalo@gmail.com',
  'Tech Scalo',
  'total',
  '8dc799f8df6693b3082fe3006b072ff9:8a8ed8ce25bca0139f5b4c84370e7bae9eca3427fc44d1ab03b87cbff1f852bf96819fbb8489bf579ab16fc264499206934ff62c1c81195072f712e12e952b31',
  true,
  '{"canManageUsers": true}'::jsonb
)
ON CONFLICT (email) DO UPDATE
SET nombre = EXCLUDED.nombre,
    role = EXCLUDED.role,
    password_hash = EXCLUDED.password_hash,
    activo = true,
    access_config = jsonb_strip_nulls(COALESCE(public.metricas_usuarios.access_config, '{}'::jsonb) || EXCLUDED.access_config),
    updated_at = now();
