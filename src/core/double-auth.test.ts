// Double authentification avant le visa (préparée le 21/12/2026, inactive).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { htmlDoubleAuth } from '../pages/bulletin-annexe';
import { codeSaisi, DOUBLE_AUTH_ACTIVE, etapeAvantVisa, qrSur } from './double-auth';

describe('double authentification', () => {
  it('reste INACTIVE tant que l’exploitant ne l’a pas décidé', () => {
    expect(DOUBLE_AUTH_ACTIVE).toBe(false);
    expect(etapeAvantVisa(false, { niveau: 'aal1', facteur: null })).toBe('signer');
  });

  it('active : code si une application est enregistrée, inscription sinon, rien en aal2', () => {
    expect(etapeAvantVisa(true, { niveau: 'aal2', facteur: 'f' })).toBe('signer');
    expect(etapeAvantVisa(true, { niveau: 'aal1', facteur: 'f' })).toBe('code');
    expect(etapeAvantVisa(true, { niveau: 'aal1', facteur: null })).toBe('inscription');
  });

  it('le code : six chiffres, espaces tolérés', () => {
    expect(codeSaisi('123 456')).toBe('123456');
    expect(codeSaisi('12345')).toBeNull();
    expect(codeSaisi('12345a')).toBeNull();
  });

  it('le QR code n’accepte qu’une image en data:, et tout est échappé', () => {
    expect(qrSur('data:image/svg+xml;utf-8,<svg/>')).not.toBeNull();
    expect(qrSur('javascript:alert(1)')).toBeNull();
    const html = htmlDoubleAuth({
      facteur: 'f',
      qr: 'data:image/svg+xml;utf-8,<svg a="1"/>',
      secret: 'AB<C',
    });
    expect(html).toContain('src="data:image/svg+xml;utf-8,&lt;svg a=&quot;1&quot;/&gt;"');
    expect(html).toContain('<code>AB&lt;C</code>');
    expect(htmlDoubleAuth(null)).not.toContain('<img');
  });

  it('le SQL préparé n’exige aal2 QUE pour poser une signature, et se retire d’une ligne', () => {
    const sql = readFileSync(
      fileURLToPath(
        new URL('../../supabase/migrations/2026-12-double-auth-responsables.sql', import.meta.url),
      ),
      'utf-8',
    );
    expect(sql).toContain('NE PAS EXÉCUTER');
    expect(sql).toContain("coalesce((select auth.jwt()) ->> 'aal', 'aal1') <> 'aal2'");
    expect(sql).toContain('new.signe_le is distinct from old.signe_le');
    expect(sql).toContain('drop trigger trg_bulletin_visa_double_auth on public.bulletins;');
  });
});
