import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseList, s3ConfigFromEnv, signRequest } from './s3.ts';
import type { S3Config } from './s3.ts';

// Exemplo oficial da documentação da AWS (Signature V4, cabeçalho Authorization, GET Object com Range).
const aws: S3Config = {
  region: 'us-east-1', bucket: 'examplebucket', accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  endpoint: 'https://s3.amazonaws.com', pathStyle: false, prefix: '', // host do exemplo: examplebucket.s3.amazonaws.com
};

test('SigV4: reproduz a assinatura do exemplo oficial da AWS (GET com Range)', () => {
  const r = signRequest(aws, { method: 'GET', key: 'test.txt', headers: { range: 'bytes=0-9' }, now: new Date('2013-05-24T00:00:00Z') });
  assert.equal(r.url, 'https://examplebucket.s3.amazonaws.com/test.txt');
  assert.match(r.headers.authorization!, /Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
  assert.match(r.headers.authorization!, /SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,/);
  assert.equal(r.headers['x-amz-content-sha256'], 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
});

test('SigV4: reproduz a assinatura do exemplo oficial da AWS (PUT Object com corpo)', () => {
  const r = signRequest(aws, { method: 'PUT', key: 'test$file.text', body: new TextEncoder().encode('Welcome to Amazon S3.'),
    headers: { date: 'Fri, 24 May 2013 00:00:00 GMT', 'x-amz-storage-class': 'REDUCED_REDUNDANCY' }, now: new Date('2013-05-24T00:00:00Z') });
  assert.match(r.headers.authorization!, /Signature=98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd$/);
});

test('SigV4: listagem (consulta ordenada e codificada)', () => {
  const r = signRequest(aws, { method: 'GET', query: { prefix: 'J', 'max-keys': '2' }, now: new Date('2013-05-24T00:00:00Z') });
  assert.equal(r.url, 'https://examplebucket.s3.amazonaws.com/?max-keys=2&prefix=J');
  assert.match(r.headers.authorization!, /Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7$/);
});

test('endereçamento: caminho (endpoint próprio), virtual-host e prefixo', () => {
  const now = new Date('2026-01-01T00:00:00Z');
  const path = signRequest({ ...aws, endpoint: 'http://minio:9000', pathStyle: true, prefix: 'escola/' }, { method: 'GET', key: 'ab/' + 'c'.repeat(32), now });
  assert.equal(path.url, `http://minio:9000/examplebucket/escola/ab/${'c'.repeat(32)}`);
  const vhost = signRequest({ ...aws, endpoint: 'https://s3.exemplo.com', pathStyle: false }, { method: 'GET', key: 'ab/x', now });
  assert.equal(vhost.url, 'https://examplebucket.s3.exemplo.com/ab/x');
  const awsPath = signRequest({ ...aws, endpoint: undefined, pathStyle: true }, { method: 'HEAD', key: 'ab/x', now });
  assert.equal(signRequest({ ...aws, endpoint: undefined }, { method: 'HEAD', key: 'ab/x', now }).url, 'https://examplebucket.s3.us-east-1.amazonaws.com/ab/x');
  assert.equal(awsPath.url, 'https://s3.us-east-1.amazonaws.com/examplebucket/ab/x');
});

test('listagem: lê chaves, tira o prefixo, trata paginação e XML escapado', () => {
  const xml = `<ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>tok&amp;1</NextContinuationToken>
    <Contents><Key>escola/ab/${'c'.repeat(32)}</Key></Contents><Contents><Key>outra/zz</Key></Contents></ListBucketResult>`;
  const r = parseList(xml, 'escola/');
  assert.deepEqual(r, { keys: [`ab/${'c'.repeat(32)}`], truncated: true, next: 'tok&1' });
});

test('configuração do ambiente: desligada sem credenciais; validações e padrões', () => {
  assert.equal(s3ConfigFromEnv({}), null);
  assert.equal(s3ConfigFromEnv({ S3_BUCKET: 'b', S3_ACCESS_KEY_ID: 'k' }), null);
  const c = s3ConfigFromEnv({ S3_BUCKET: 'b', S3_ACCESS_KEY_ID: 'k', S3_SECRET_ACCESS_KEY: 's', S3_ENDPOINT: 'https://x.com', S3_PREFIX: '/pasta' })!;
  assert.deepEqual([c.region, c.pathStyle, c.prefix], ['us-east-1', true, 'pasta/']);
  assert.equal(s3ConfigFromEnv({ S3_BUCKET: 'b', S3_ACCESS_KEY_ID: 'k', S3_SECRET_ACCESS_KEY: 's' })!.pathStyle, false); // AWS: virtual-host
  assert.throws(() => s3ConfigFromEnv({ S3_BUCKET: 'b', S3_ACCESS_KEY_ID: 'k', S3_SECRET_ACCESS_KEY: 's', S3_ENDPOINT: 'ftp://x' }), /inválido/);
});
