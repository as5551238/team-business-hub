import { describe, it, expect } from 'vitest';
import { defaultCloudConfig } from './cloudConfig';

describe('云端连接的默认配置', () => {
  it('总是给出可用的地址和公钥（构建时没有设置环境变量时使用内置默认值）', () => {
    const c = defaultCloudConfig();
    expect(c.url).toMatch(/^https:\/\//);
    expect(c.anonKey.length).toBeGreaterThan(10);
  });
});
