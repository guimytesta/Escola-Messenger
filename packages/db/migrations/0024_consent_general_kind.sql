-- Autorização sem "tipo": o pedido passa a ser genérico (os pedidos antigos de passeio e uso de imagem continuam válidos).
ALTER TABLE consent_requests DROP CONSTRAINT IF EXISTS consent_requests_kind_check;
ALTER TABLE consent_requests ADD CONSTRAINT consent_requests_kind_check CHECK (kind IN ('outing', 'image', 'general'));
