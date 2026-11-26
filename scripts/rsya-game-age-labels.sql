-- Правки для существующих игр. Проверки идентификатора, адреса и прежней метки
-- позволяют повторно выполнить скрипт после прерванного развёртывания.
BEGIN IMMEDIATE;

UPDATE games
SET age = '12+'
WHERE id = '5db16f61950d9a91' AND slug = 'pumpkin-survival' AND age = '0+';

UPDATE games
SET age = '16+'
WHERE id = '45a351bf7c4cb436' AND slug = 'looksmaxx-simulator' AND age = '6+';

COMMIT;
