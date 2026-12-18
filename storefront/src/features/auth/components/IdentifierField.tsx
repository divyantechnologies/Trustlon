'use client';

import type { FieldErrors, UseFormReturn } from 'react-hook-form';
import { Button, MobileField, TextField } from '@/components/ui';
import { useI18n } from '@/lib/i18n/language-provider';
import { DEFAULT_COUNTRY } from '@/lib/phone';
import type { IdentifierValues } from '../schemas';

type IdentifierFormValues = IdentifierValues & Record<string, unknown>;

export const identifierDefaults: IdentifierValues = {
  mode: 'email',
  email: '',
  phoneCountry: DEFAULT_COUNTRY,
  phoneNational: '',
};

/**
 * Email field with a switch to a mobile number field (with country code). With
 * `allowTrustlonId`, the email field also takes a brand's or partner's Trustlon ID.
 */
export function IdentifierField<T extends IdentifierFormValues>({
  form,
  allowTrustlonId = false,
}: {
  form: UseFormReturn<T>;
  allowTrustlonId?: boolean;
}) {
  const { t, language } = useI18n();
  // The form's own value type is wider than IdentifierValues; work against the shared fields only.
  const f = form as unknown as UseFormReturn<IdentifierValues>;
  const errors = f.formState.errors as FieldErrors<IdentifierValues>;
  const mode = f.watch('mode');
  const country = f.watch('phoneCountry') || DEFAULT_COUNTRY;

  const switchMode = () => {
    f.clearErrors();
    f.setValue('mode', mode === 'email' ? 'phone' : 'email');
  };

  const switcher = (
    <Button type="button" variant="link" className="text-xs" onClick={switchMode}>
      {mode === 'email' ? t.identifier.useMobile : t.identifier.useEmail}
    </Button>
  );

  if (mode === 'phone') {
    return (
      <MobileField
        key="phone"
        label={t.fields.mobile}
        country={country}
        onCountryChange={(next) => f.setValue('phoneCountry', next)}
        locale={language}
        countryLabel={t.fields.country}
        placeholder={t.placeholders.mobile}
        autoFocus
        error={errors.phoneNational?.message}
        aside={switcher}
        {...f.register('phoneNational')}
      />
    );
  }

  return (
    <TextField
      key="email"
      label={allowTrustlonId ? t.fields.emailOrTrustlonId : t.fields.email}
      type={allowTrustlonId ? 'text' : 'email'}
      inputMode={allowTrustlonId ? 'email' : undefined}
      autoCapitalize="none"
      autoComplete="username"
      placeholder={allowTrustlonId ? t.placeholders.emailOrTrustlonId : t.placeholders.email}
      error={errors.email?.message}
      aside={switcher}
      {...f.register('email')}
    />
  );
}
