import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Save, ShieldCheck, ShieldAlert, LogOut } from 'lucide-react';
import { useAuthContext } from '../../context/AuthContext.jsx';
import { profileService } from '../../services/profileService';
import { useToast } from '../../context/ToastContext';
import { Sidebar } from '../../components/layout/Sidebar.jsx';
import { SectionCard } from '../../components/common/SectionCard.jsx';
import { Button } from '../../components/common/Button.jsx';
import { Spinner } from '../../components/common/Spinner.jsx';

const EDITABLE = [
  'fullName',
  'phone',
  'specialty',
  'licenseNumber',
  'stateMedicalCouncil',
  'clinicName',
  'clinicAddress',
  'city',
  'postalCode',
  'latitude',
  'longitude',
  'acceptingPatients',
];

const FIELDS = [
  { key: 'fullName', label: 'Full name' },
  { key: 'phone', label: 'Phone', type: 'tel' },
  { key: 'specialty', label: 'Specialty' },
  { key: 'licenseNumber', label: 'Medical licence number' },
  { key: 'stateMedicalCouncil', label: 'State medical council' },
  { key: 'clinicName', label: 'Clinic name' },
  { key: 'clinicAddress', label: 'Clinic street address' },
  { key: 'city', label: 'City' },
  { key: 'postalCode', label: 'Postal / PIN code' },
  { key: 'latitude', label: 'Latitude (optional, for distance search)', type: 'number', step: 'any' },
  { key: 'longitude', label: 'Longitude (optional, for distance search)', type: 'number', step: 'any' },
];

export default function ClinicianProfile() {
  const [collapsed, setCollapsed] = useState(false);
  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const { showToast } = useToast();
  const { logout } = useAuthContext();
  const navigate = useNavigate();

  async function handleLogout() {
    setSigningOut(true);
    const { error } = (await logout()) ?? {};
    if (error) {
      showToast(error.message || 'Could not sign you out.', 'error');
      setSigningOut(false);
      return;
    }
    navigate('/login', { replace: true });
  }

  useEffect(() => {
    profileService
      .getProfile()
      .then((data) => {
        setProfile(data);
        setForm(
          EDITABLE.reduce(
            (f, k) => ({
              ...f,
              [k]: k === 'acceptingPatients' ? Boolean(data?.acceptingPatients ?? true) : (data?.[k] ?? ''),
            }),
            {}
          )
        );
      })
      .catch((err) => showToast(err.message || 'Could not load your profile.', 'error'))
      .finally(() => setLoading(false));
  }, [showToast]);

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function handleSubmit(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const changes = EDITABLE.reduce((payload, key) => {
        if (key === 'acceptingPatients') {
          return { ...payload, acceptingPatients: Boolean(form.acceptingPatients) };
        }
        if (key === 'latitude' || key === 'longitude') {
          const val = form[key];
          return { ...payload, [key]: val === '' || val == null ? null : Number(val) };
        }
        return { ...payload, [key]: form[key] === '' ? null : form[key] };
      }, {});
      setProfile(await profileService.updateProfile(changes));
      showToast('Profile updated.');
    } catch (err) {
      showToast(err.message || 'Could not save your profile.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex h-screen overflow-hidden bg-canvas">
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((v) => !v)} />

      <main className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto max-w-2xl">
          {loading ? (
            <div className="flex items-center justify-center gap-3 py-24 text-ink-3">
              <Spinner /> Loading your profile…
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <SectionCard
                icon="users"
                title="My profile"
                subtitle="Shown to your patients on their appointments"
                bodyClassName="p-5"
                action={
                  <span
                    className={`pill ${
                      profile?.isVerified
                        ? 'border-sage-border bg-sage-surface text-sage-ink'
                        : 'border-olive-border bg-olive-surface text-olive'
                    }`}
                  >
                    {profile?.isVerified ? <ShieldCheck size={13} /> : <ShieldAlert size={13} />}
                    {profile?.isVerified ? 'Verified' : 'Pending verification'}
                  </span>
                }
              >
                <div className="space-y-4">
                  {FIELDS.map(({ key, label, type = 'text', step }) => (
                    <div key={key}>
                      <label
                        htmlFor={`profile-${key}`}
                        className="mb-1.5 block text-label-md text-ink-2"
                      >
                        {label}
                      </label>
                      <input
                        id={`profile-${key}`}
                        type={type}
                        step={step}
                        value={form[key] ?? ''}
                        onChange={set(key)}
                        className="field h-10"
                      />
                    </div>
                  ))}

                  <label className="flex items-center justify-between gap-3 pt-2 cursor-pointer">
                    <span className="text-label-md text-ink-2">Accepting new patient visit requests</span>
                    <input
                      type="checkbox"
                      checked={Boolean(form.acceptingPatients)}
                      onChange={(e) => setForm((f) => ({ ...f, acceptingPatients: e.target.checked }))}
                      className="h-4 w-4 accent-cypress rounded"
                    />
                  </label>

                  <p className="text-body-sm text-ink-3">
                    Verification is granted by an administrator and cannot be set here.
                  </p>
                </div>
              </SectionCard>

              <Button type="submit" disabled={saving} className="w-full">
                <Save size={16} />
                {saving ? 'Saving…' : 'Save changes'}
              </Button>
            </form>
          )}

          {/* Outside the loading branch: signing out must work even if the profile failed to load. */}
          <SectionCard icon="logout" title="Sign out" subtitle="End your session on this device" className="mt-4" bodyClassName="p-5">
            <Button type="button" variant="urgent" onClick={handleLogout} disabled={signingOut} className="w-full">
              <LogOut size={16} />
              {signingOut ? 'Signing out…' : 'Sign out'}
            </Button>
          </SectionCard>
        </div>
      </main>
    </div>
  );
}
