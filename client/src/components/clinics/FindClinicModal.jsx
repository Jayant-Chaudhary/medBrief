import { useState, useEffect, useCallback } from 'react';
import { MapPin, Search, Navigation, Calendar, CheckCircle2 } from 'lucide-react';
import { clinicService } from '../../services/clinicService';
import { useToast } from '../../context/ToastContext';
import { Modal } from '../ui/Modal';
import { Button } from '../ui/Button';
import { Badge } from '../ui/Badge';

export default function FindClinicModal({ open, onClose, onRequested }) {
  const { showToast } = useToast();

  const [search, setSearch] = useState('');
  const [radiusKm, setRadiusKm] = useState(25);
  const [coords, setCoords] = useState(null);
  const [locating, setLocating] = useState(false);

  const [clinics, setClinics] = useState([]);
  const [loading, setLoading] = useState(false);

  const [selectedClinic, setSelectedClinic] = useState(null);
  const [preferredAt, setPreferredAt] = useState(() => {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    d.setMinutes(0, 0, 0);
    return d.toISOString().slice(0, 16);
  });
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadClinics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await clinicService.searchClinics({
        lat: coords?.lat,
        lng: coords?.lng,
        radiusKm,
        search,
      });
      setClinics(res?.clinics || []);
    } catch (err) {
      showToast(err?.message || 'Could not load verified clinics.', 'error');
    } finally {
      setLoading(false);
    }
  }, [coords, radiusKm, search, showToast]);

  useEffect(() => {
    if (open) {
      loadClinics();
    } else {
      setSelectedClinic(null);
    }
  }, [open, loadClinics]);

  const handleShareLocation = () => {
    if (!navigator.geolocation) {
      showToast('Location is not supported in this browser. Use city or pincode search.', 'info');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocating(false);
      },
      () => {
        showToast('Location permission denied. You can still search by city or pincode.', 'info');
        setLocating(false);
      },
      { timeout: 8000 }
    );
  };

  const handleSubmitRequest = async (e) => {
    e.preventDefault();
    if (!selectedClinic || !preferredAt) return;
    setSubmitting(true);
    try {
      await clinicService.requestAppointment({
        clinicianId: selectedClinic.clinicianId,
        preferredAt: new Date(preferredAt).toISOString(),
        reason,
      });
      showToast('Visit request sent! The clinic will confirm your appointment.', 'success');
      setSelectedClinic(null);
      setReason('');
      await onRequested?.();
      onClose();
    } catch (err) {
      showToast(err?.message || 'Could not send visit request.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={selectedClinic ? `Request Visit · ${selectedClinic.clinicName}` : 'Find a Verified Clinic'}
    >
      {selectedClinic ? (
        <form onSubmit={handleSubmitRequest} className="space-y-4">
          <div className="rounded-xl bg-canvas p-3 text-sm border border-ink-soft/10">
            <p className="font-bold text-ink">{selectedClinic.clinicName}</p>
            <p className="text-xs text-ink-soft">
              {selectedClinic.fullName} · {selectedClinic.specialty}
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-ink mb-1">
              Preferred Date & Time
            </label>
            <input
              type="datetime-local"
              required
              value={preferredAt}
              onChange={(e) => setPreferredAt(e.target.value)}
              className="w-full rounded-lg border border-ink-soft/20 bg-canvas px-3 py-2 text-sm text-ink"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-ink mb-1">
              Reason or notes (optional)
            </label>
            <textarea
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Routine prenatal check-up, first visit…"
              className="w-full rounded-lg border border-ink-soft/20 bg-canvas p-3 text-sm text-ink"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setSelectedClinic(null)}>
              Back
            </Button>
            <Button type="submit" loading={submitting}>
              <CheckCircle2 size={15} className="mr-1" /> Send visit request
            </Button>
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search clinic name, city, or specialty…"
                className="w-full rounded-lg border border-ink-soft/20 bg-canvas pl-8 pr-3 py-2 text-sm text-ink"
              />
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              loading={locating}
              onClick={handleShareLocation}
            >
              <Navigation size={14} className="mr-1" />
              {coords ? 'Location active' : 'Near me'}
            </Button>
          </div>

          {coords && (
            <div className="flex items-center justify-between gap-3 text-xs text-ink-soft bg-canvas rounded-lg px-3 py-2">
              <span>Search radius: <strong>{radiusKm} km</strong></span>
              <select
                value={radiusKm}
                onChange={(e) => setRadiusKm(Number(e.target.value))}
                className="rounded border border-ink-soft/20 bg-raised px-2 py-1 text-ink"
              >
                {[10, 25, 50, 100].map((km) => (
                  <option key={km} value={km}>{km} km</option>
                ))}
              </select>
            </div>
          )}

          <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
            {loading ? (
              <p className="text-sm text-ink-soft py-4 text-center">Searching verified clinics…</p>
            ) : clinics.length === 0 ? (
              <p className="text-sm text-ink-soft py-4 text-center">
                No verified clinics matched your filter. Try widening the radius or clearing search.
              </p>
            ) : (
              clinics.map((clinic) => (
                <div
                  key={clinic.clinicianId}
                  className="rounded-xl bg-canvas p-3.5 border border-ink-soft/15 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-bold text-sm text-ink truncate">{clinic.clinicName}</p>
                      {clinic.distanceKm != null && (
                        <Badge variant="primary" className="text-xs">
                          {clinic.distanceKm} km
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-ink-soft">
                      {clinic.fullName} · {clinic.specialty}
                    </p>
                    {(clinic.city || clinic.clinicAddress) && (
                      <p className="text-xs text-ink-soft flex items-center gap-1">
                        <MapPin size={11} />
                        {[clinic.clinicAddress, clinic.city, clinic.postalCode].filter(Boolean).join(', ')}
                      </p>
                    )}
                  </div>
                  <Button size="sm" onClick={() => setSelectedClinic(clinic)} className="shrink-0">
                    <Calendar size={14} className="mr-1" /> Request
                  </Button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
