-- 核对生产库的默认管理员身份后执行。目标行已改名时可安全重复执行。
UPDATE users
SET name = 'admin',
    updatedAt = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
WHERE id = 'admin'
  AND role = 'admin'
  AND name = '管理员'
  AND NOT EXISTS (
    SELECT 1
    FROM users AS other
    WHERE other.id <> 'admin'
      AND (
        lower(trim(other.id)) IN ('admin', '管理员')
        OR lower(trim(other.name)) IN ('admin', '管理员')
      )
  );
