-- dana DB 안의 권한(한 번만, Entra 관리자가 postgres DB에 접속해 실행).
-- dana-api-id에게 dana DB만 주고, 구앱 daoncare DB에는 아무 권한도 주지 않는다.
-- 1) postgres DB에서: Entra 주체를 DB 역할로 만든다
SELECT * FROM pgaadauth_create_principal('dana-api-id', false, false);
-- 2) dana DB에서: 소유 권한
\connect dana
GRANT ALL ON SCHEMA public TO "dana-api-id";
ALTER DATABASE dana OWNER TO "dana-api-id";
-- 3) daoncare DB에는 아무것도 하지 않는다(구앱을 고치지 않음). dana-api-id는 관리자가 아니고
--    daoncare 테이블에 권한을 받은 적이 없으므로 그 데이터를 읽거나 쓸 수 없다.
