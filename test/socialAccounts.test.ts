import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSocialAccount } from '../src/db/people.ts';
import { profileUrl } from '../src/lib/sourceLinks.ts';

const link = (n: 'linkedin' | 'facebook' | 'discord', input: string) => {
  const a = parseSocialAccount(n, input);
  return a && profileUrl(n, a.externalId, a.handle || null);
};

test('a pasted LinkedIn profile link or slug becomes a working profile link', () => {
  assert.equal(link('linkedin', 'https://www.linkedin.com/in/jane-doe-42/?originalSubdomain=us'), 'https://www.linkedin.com/in/jane-doe-42');
  assert.equal(link('linkedin', 'linkedin.com/in/jane-doe-42'), 'https://www.linkedin.com/in/jane-doe-42');
  assert.equal(link('linkedin', 'jane-doe-42'), 'https://www.linkedin.com/in/jane-doe-42');
  assert.equal(parseSocialAccount('linkedin', 'https://www.linkedin.com/company/acme'), null);
});

test('Facebook usernames and profile.php links', () => {
  assert.equal(link('facebook', 'https://www.facebook.com/jane.doe/'), 'https://www.facebook.com/jane.doe');
  assert.equal(link('facebook', 'https://m.facebook.com/profile.php?id=100012345678'), 'https://www.facebook.com/profile.php?id=100012345678');
  assert.equal(link('facebook', 'jane.doe'), 'https://www.facebook.com/jane.doe');
  assert.equal(parseSocialAccount('facebook', 'not a profile'), null);
});

test('Discord user IDs link; usernames are kept without a link', () => {
  assert.equal(link('discord', '123456789012345678'), 'https://discord.com/users/123456789012345678');
  assert.equal(link('discord', 'https://discord.com/users/123456789012345678'), 'https://discord.com/users/123456789012345678');
  assert.deepEqual(parseSocialAccount('discord', '@jane_doe'), { externalId: 'username:jane_doe', handle: '@jane_doe' });
  assert.equal(link('discord', '@jane_doe'), null);
});
