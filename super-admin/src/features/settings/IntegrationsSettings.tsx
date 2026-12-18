'use client';

import { useState } from 'react';
import { Toggle } from '@/components/ui';
import { ListSelect, TextField } from '@/design-system';
import { Section, SettingsGroupPage, type Setter } from './SettingsGroupPage';

interface Integration {
  provider: string;
  enabled: boolean;
  keyId: string;
  /** Masked when saved (••••1234); null when none. */
  secret: string | null;
}

interface Integrations {
  splitPayments: Integration;
  maps: Integration;
  logistics: Integration;
  communications: Integration;
}

const KINDS: Array<{
  key: keyof Integrations;
  title: string;
  description: string;
  providers: Array<{ value: string; label: string }>;
  keyLabel: string;
  secretLabel: string;
}> = [
  {
    key: 'splitPayments',
    title: 'Split payments',
    description: 'Routes each online payment between the brand and the fulfilling partner.',
    providers: [
      { value: 'RAZORPAY_ROUTE', label: 'Razorpay Route' },
      { value: 'CASHFREE', label: 'Cashfree' },
    ],
    keyLabel: 'Key ID / App ID',
    secretLabel: 'Key secret',
  },
  {
    key: 'maps',
    title: 'Maps and distance',
    description: 'Road distance and travel time for partner reach times and delivery fees.',
    providers: [
      { value: 'GOOGLE_MAPS', label: 'Google Maps' },
      { value: 'MAPMYINDIA', label: 'MapmyIndia' },
    ],
    keyLabel: 'Client ID (optional)',
    secretLabel: 'API key',
  },
  {
    key: 'logistics',
    title: 'Logistics',
    description: 'Courier and hyperlocal delivery partner for pickups and tracking.',
    providers: [
      { value: 'SHIPROCKET', label: 'Shiprocket' },
      { value: 'DELHIVERY', label: 'Delhivery' },
      { value: 'PORTER', label: 'Porter' },
      { value: 'DUNZO', label: 'Dunzo' },
    ],
    keyLabel: 'Account email / client ID',
    secretLabel: 'API token',
  },
  {
    key: 'communications',
    title: 'Communications and call masking',
    description: 'Masked calls between customers and partners, SMS and WhatsApp messages.',
    providers: [
      { value: 'EXOTEL', label: 'Exotel' },
      { value: 'TWILIO', label: 'Twilio' },
      { value: 'GUPSHUP', label: 'Gupshup' },
    ],
    keyLabel: 'Account SID / user ID',
    secretLabel: 'Auth token',
  },
];

function Secret({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null;
  onChange: (v: string | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  if (!editing && value) {
    return (
      <div>
        <p className="mb-1.5 text-sm font-medium text-navy">{label}</p>
        <div className="flex items-center gap-2">
          <code className="rounded bg-slate-100 px-2 py-1 text-sm">{value}</code>
          <button
            type="button"
            className="text-sm text-teal-600 hover:underline"
            onClick={() => setEditing(true)}
          >
            Replace
          </button>
        </div>
      </div>
    );
  }
  return (
    <TextField
      label={label}
      type="password"
      autoComplete="off"
      value={value && !value.startsWith('••••') ? value : ''}
      placeholder={value ? 'Leave empty to keep the saved one' : ''}
      onChange={(e) => onChange(e.target.value || value)}
      hint="Stored encrypted. Never shown again after saving."
    />
  );
}

function IntegrationCard({
  kind,
  d,
  set,
}: {
  kind: (typeof KINDS)[number];
  d: Integrations;
  set: Setter<Integrations>;
}) {
  const value = d[kind.key];
  const update = (patch: Partial<Integration>) =>
    set((x) => ({ ...x, [kind.key]: { ...x[kind.key], ...patch } }));
  return (
    <Section title={kind.title} description={kind.description}>
      <Toggle
        label="Use this integration"
        checked={value.enabled}
        onChange={(enabled) => update({ enabled })}
      />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <ListSelect
          label="Provider"
          value={value.provider}
          onChange={(provider) => update({ provider })}
          options={kind.providers}
        />
        <TextField
          label={kind.keyLabel}
          value={value.keyId}
          maxLength={120}
          onChange={(e) => update({ keyId: e.target.value.trim() })}
        />
        <Secret
          label={kind.secretLabel}
          value={value.secret}
          onChange={(secret) => update({ secret })}
        />
      </div>
    </Section>
  );
}

/** API Integrations (SRS Module 3, 3.10.2): third-party providers and their keys. Super Admin only. */
export function IntegrationsSettings() {
  return (
    <SettingsGroupPage<Integrations>
      group="integrations"
      title="API Integrations"
      description="Providers for split payments, maps, logistics and call masking. Keys are stored encrypted and never shown again."
      superAdminOnly
      validate={(d) => {
        const missing = KINDS.find((k) => d[k.key].enabled && !d[k.key].secret);
        return missing ? `${missing.title}: add the ${missing.secretLabel.toLowerCase()}` : null;
      }}
    >
      {(d, set) => (
        <>
          {KINDS.map((kind) => (
            <IntegrationCard key={kind.key} kind={kind} d={d} set={set} />
          ))}
        </>
      )}
    </SettingsGroupPage>
  );
}
