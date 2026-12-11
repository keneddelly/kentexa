import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import BackBar from '../../public/components/BackBar';
import api from '../../api/api';
import LocationPicker from '../../public/components/LocationPicker';
import LineIcon from '../../public/components/LineIcon';

// Kentexa palette (matches the rest of the app)
const INK = '#0f1419';
const MUTED = '#536471';
const LINE = '#eff3f4';
const BLUE = '#1d4ed8';

const card = { backgroundColor: '#fff', border: `1px solid ${LINE}`, borderRadius: 16, padding: 18, marginBottom: 14 };
const sectionTitle = { fontSize: 16, fontWeight: 800, color: INK, margin: '0 0 4px' };
const sectionHint = { fontSize: 14, color: MUTED, margin: '0 0 14px', lineHeight: 1.4 };
const labelStyle = { display: 'block', fontSize: 14, fontWeight: 700, color: INK, marginBottom: 6 };
const helpStyle = { fontSize: 13, color: MUTED, marginTop: 6, lineHeight: 1.4 };
// 16px text stops iOS from zooming the page when a field is tapped
const inputStyle = { width: '100%', padding: '12px 14px', borderRadius: 12, border: `1px solid #cfd9de`, fontSize: 16, outline: 'none', boxSizing: 'border-box', backgroundColor: '#fff', color: INK, fontFamily: 'inherit' };
const fieldWrap = { marginBottom: 16 };
const uploadBtn = { display: 'inline-block', padding: '9px 16px', borderRadius: 999, backgroundColor: BLUE, color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer' };

const StoreSettings = ({ userId, onNavigate }) => {
  const { t } = useTranslation();
  const [storeLocation, setStoreLocation] = useState({
    regionId: null, regionName: '', districtId: null, districtName: '', wardId: null, wardName: ''
  });
  const [form, setForm] = useState({
    storeName: '', storeWhatsApp: '', storeTagline: '', storeDescription: '',
    logo: '', coverImage: '', businessLocation: '', businessHours: '',
    sellerPickupAddress: '',
    pickupAvailable: false, freeDelivery: false, fastShipping: false,
    galleryImages: [],
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving]   = useState(false);
  const [uploading, setUploading] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError]     = useState('');
  // The business CommerceProfile this settings page edits, so "view your store" after saving
  // lands on the business identity, not the account's personal profile.
  const [businessProfileId, setBusinessProfileId] = useState(null);

  useEffect(() => {
    fetchProfile();
    api.get(`/profiles/for-user/${userId}`)
      .then(r => setBusinessProfileId((r.data || []).find(p => p.type === 'business')?.id || null))
      .catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchProfile = async () => {
    try {
      setLoading(true);
      const res = await api.get(`/stores/${userId}`);
      const s = res.data.seller;
      setForm({
        storeName:        s.storeName || '',
        storeWhatsApp:    s.storeWhatsApp || '',
        storeTagline:     s.storeTagline || '',
        storeDescription: s.storeDescription || '',
        logo:             s.logo || '',
        coverImage:       s.coverImage || '',
        sellerPickupAddress: s.sellerPickupAddress || '',
        businessLocation: s.businessLocation || '',
        businessHours:    s.businessHours || '',
        pickupAvailable:  s.pickupAvailable || false,
        freeDelivery:     s.freeDelivery || false,
        fastShipping:     s.fastShipping || false,
        galleryImages:    s.galleryImages || [],
      });
    } catch (err) {
      setError('Imeshindwa kupakia taarifa za duka');
    } finally {
      setLoading(false);
    }
  };

  const handleImageUpload = async (e, field) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      setUploading(field);
      const formData = new FormData();
      formData.append('files', file);
      const res = await api.post('/upload/images', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
      const url = res.data.urls?.[0] || res.data.url || res.data.path;
      if (field === 'gallery') {
        setForm(f => ({ ...f, galleryImages: [...f.galleryImages, url] }));
      } else {
        setForm(f => ({ ...f, [field]: url }));
      }
    } catch (err) {
      setError('Upload ya picha imeshindwa');
    } finally {
      setUploading('');
    }
  };

  const removeGalleryImage = (idx) => {
    setForm(f => ({ ...f, galleryImages: f.galleryImages.filter((_, i) => i !== idx) }));
  };

  const handleSave = async () => {
    try {
      setSaving(true);
      setError(''); setMessage('');
      await api.patch('/stores/profile', form);
      setMessage('Mipangilio ya duka imehifadhiwa!');
      // Take the seller to the public store page so they can see how it looks
      setTimeout(() => {
        if (onNavigate && userId) {
          onNavigate(`CommerceProfile-${userId}`,
            businessProfileId ? { commerceProfileId: businessProfileId } : undefined);
        }
      }, 1200);
    } catch (err) {
      setError(err?.response?.data?.message || 'Imeshindwa kuhifadhi');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div style={{ padding: 24, color: MUTED }}>Inapakia mipangilio ya duka...</div>;

  return (
    <div style={{ maxWidth: 640, margin: '0 auto', padding: '16px 16px 120px', color: INK, fontFamily: 'inherit' }}>
      <BackBar onBack={() => onNavigate('back')} title="Mipangilio ya Duka" />

      <h2 style={{ fontSize: 22, fontWeight: 800, color: INK, margin: '8px 0 4px' }}>Duka lako</h2>
      <p style={{ fontSize: 15, color: MUTED, margin: '0 0 16px', lineHeight: 1.4 }}>
        Hiki ndicho wateja wanachokiona wanapotembelea duka lako.
      </p>

      {/* Explains the difference between store name and profile name */}
      <div style={{ backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e3a8a', borderRadius: 14, padding: '12px 14px', marginBottom: 14, fontSize: 14, lineHeight: 1.45 }}>
        Jina la duka hapa ni tofauti na jina la wasifu wako wa umma. Ili kubadili jina la wasifu, tumia <strong>Hariri wasifu wa umma</strong>.
      </div>

      {message && <div role="status" style={{ backgroundColor: '#dcfce7', color: '#15803d', padding: '12px 14px', borderRadius: 12, marginBottom: 14, fontSize: 15 }}>{message}</div>}
      {error   && <div role="alert" style={{ backgroundColor: '#fee2e2', color: '#b91c1c', padding: '12px 14px', borderRadius: 12, marginBottom: 14, fontSize: 15 }}>{error}</div>}

      {/* Identity */}
      <section style={card}>
        <h3 style={sectionTitle}>Utambulisho</h3>
        <p style={sectionHint}>Jina na maelezo yanayoonekana kwenye duka lako.</p>

        <div style={fieldWrap}>
          <label htmlFor="storeName" style={labelStyle}>Jina la duka</label>
          <input id="storeName" type="text" value={form.storeName} onChange={e => setForm({ ...form, storeName: e.target.value })}
            placeholder="Mfano: BiS Security Solutions" style={inputStyle} />
        </div>

        <div style={fieldWrap}>
          <label htmlFor="storeTagline" style={labelStyle}>Kauli mbiu fupi</label>
          <input id="storeTagline" type="text" value={form.storeTagline} onChange={e => setForm({ ...form, storeTagline: e.target.value })}
            placeholder="Mfano: Kamera za usalama • Umeme" style={inputStyle} />
        </div>

        <div style={fieldWrap}>
          <label htmlFor="storeDescription" style={labelStyle}>Maelezo ya duka</label>
          <textarea id="storeDescription" value={form.storeDescription} onChange={e => setForm({ ...form, storeDescription: e.target.value })}
            placeholder="Waambie wateja kuhusu biashara yako..." rows={4} style={{ ...inputStyle, resize: 'vertical' }} />
        </div>

        <div style={fieldWrap}>
          <label htmlFor="storeWhatsApp" style={labelStyle}>Namba ya WhatsApp ya duka</label>
          <input id="storeWhatsApp" type="tel" value={form.storeWhatsApp} onChange={e => setForm({ ...form, storeWhatsApp: e.target.value })}
            placeholder="Mfano: 0788 000 000" style={inputStyle} />
          <div style={helpStyle}>Wateja wakibonyeza WhatsApp kufuatilia agizo, watapata namba hii.</div>
        </div>
      </section>

      {/* Pictures */}
      <section style={card}>
        <h3 style={sectionTitle}>Picha</h3>
        <p style={sectionHint}>Picha nzuri zinamjengea mteja imani.</p>

        <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 18 }}>
          <div style={{ width: 72, height: 72, borderRadius: 16, backgroundColor: LINE, overflow: 'hidden', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {form.logo ? <img src={form.logo} alt="Nembo ya duka" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <LineIcon name="store" size={32} />}
          </div>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>Nembo</div>
            <label style={uploadBtn}>
              {uploading === 'logo' ? 'Inapakia...' : 'Pakia nembo'}
              <input type="file" accept="image/*" onChange={e => handleImageUpload(e, 'logo')} style={{ display: 'none' }} />
            </label>
          </div>
        </div>

        <div style={{ marginBottom: 18 }}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>Picha ya juu (banner)</div>
          <div style={{ width: '100%', height: 120, borderRadius: 14, backgroundColor: LINE, overflow: 'hidden', marginBottom: 10 }}>
            {form.coverImage && <img src={form.coverImage} alt="Picha ya juu" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />}
          </div>
          <label style={uploadBtn}>
            {uploading === 'coverImage' ? 'Inapakia...' : 'Pakia banner'}
            <input type="file" accept="image/*" onChange={e => handleImageUpload(e, 'coverImage')} style={{ display: 'none' }} />
          </label>
        </div>

        <div>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 6 }}>Picha za duka</div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
            {form.galleryImages.map((img, i) => (
              <div key={i} style={{ position: 'relative', width: 84, height: 84 }}>
                <img src={img} alt={`Picha ya duka ${i + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 12 }} />
                <button type="button" aria-label="Ondoa picha" onClick={() => removeGalleryImage(i)}
                  style={{ position: 'absolute', top: -6, right: -6, width: 24, height: 24, borderRadius: '50%', backgroundColor: '#b91c1c', color: '#fff', border: 'none', cursor: 'pointer', fontSize: 14, fontWeight: 800, lineHeight: 1 }}>×</button>
              </div>
            ))}
          </div>
          <label style={{ ...uploadBtn, backgroundColor: LINE, color: INK }}>
            {uploading === 'gallery' ? 'Inapakia...' : '+ Ongeza picha'}
            <input type="file" accept="image/*" onChange={e => handleImageUpload(e, 'gallery')} style={{ display: 'none' }} />
          </label>
        </div>
      </section>

      {/* Location and hours */}
      <section style={card}>
        <h3 style={sectionTitle}>Eneo na saa</h3>
        <p style={sectionHint}>Chagua eneo la biashara kutoka kwenye orodha.</p>

        <div style={fieldWrap}>
          <label style={labelStyle}>Eneo la biashara (Mkoa / Wilaya / Kata)</label>
          <LocationPicker
            value={storeLocation}
            onChange={loc => {
              setStoreLocation(loc);
              setForm(prev => ({
                ...prev,
                businessLocation: [loc.wardName, loc.districtName, loc.regionName].filter(Boolean).join(', '),
                businessCity:     loc.districtName || loc.regionName || '',
                businessDistrict: loc.districtName || '',
                businessRegion:   loc.regionName   || '',
              }));
            }}
          />
          {form.businessLocation ? <div style={{ ...helpStyle, color: '#15803d' }}>{form.businessLocation}</div> : null}
        </div>

        <div style={fieldWrap}>
          <label htmlFor="sellerPickupAddress" style={labelStyle}>Anwani ya kuchukua bidhaa</label>
          <textarea id="sellerPickupAddress" value={form.sellerPickupAddress} onChange={e => setForm({ ...form, sellerPickupAddress: e.target.value })}
            rows={3} placeholder="Mfano: Jengo la rangi ya njano, karibu na kanisa, namba ya simu: 0788..."
            style={{ ...inputStyle, resize: 'vertical' }} />
          <div style={helpStyle}>Maelekezo mazuri humsaidia wakala kukupata haraka.</div>
        </div>

        <div>
          <label htmlFor="businessHours" style={labelStyle}>Saa za kazi</label>
          <input id="businessHours" type="text" value={form.businessHours} onChange={e => setForm({ ...form, businessHours: e.target.value })}
            placeholder="Mfano: 8:00 asubuhi - 7:00 mchana" style={inputStyle} />
        </div>
      </section>

      {/* Delivery options */}
      <section style={card}>
        <h3 style={sectionTitle}>Usafirishaji</h3>
        <p style={sectionHint}>Waonyeshe wateja jinsi wanavyoweza kupata bidhaa.</p>
        {[
          { key: 'pickupAvailable', label: 'Kuchukua mwenyewe', desc: 'Wateja wanaweza kuchukua kutoka eneo lako' },
          { key: 'freeDelivery',    label: 'Usafirishaji bure', desc: 'Unatoa usafirishaji bila malipo kwa oda' },
          { key: 'fastShipping',    label: 'Usafirishaji wa haraka', desc: 'Unasafirisha oda haraka (siku hiyo au inayofuata)' },
        ].map(opt => (
          <label key={opt.key} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0', cursor: 'pointer', borderTop: `1px solid ${LINE}` }}>
            <input type="checkbox" checked={form[opt.key]} onChange={e => setForm({ ...form, [opt.key]: e.target.checked })}
              style={{ width: 20, height: 20, accentColor: BLUE, flexShrink: 0 }} />
            <div>
              <div style={{ fontSize: 15, fontWeight: 700, color: INK }}>{opt.label}</div>
              <div style={{ fontSize: 13, color: MUTED }}>{opt.desc}</div>
            </div>
          </label>
        ))}
      </section>

      {/* Payouts */}
      <section style={card}>
        <h3 style={sectionTitle}>{t('payout_settings.title')}</h3>
        <p style={sectionHint}>{t('payout_settings.hint')}</p>
        <button type="button" onClick={() => onNavigate('PayoutSettings')}
          style={{ padding: '12px 18px', fontSize: 15, fontWeight: 700, border: `1px solid ${BLUE}`, borderRadius: 999, background: '#fff', color: BLUE, cursor: 'pointer' }}>
          {t('payout_settings.title')}
        </button>
      </section>

      {/* Sticky save bar */}
      <div style={{ position: 'fixed', left: 0, right: 0, bottom: 0, padding: '12px 16px calc(12px + env(safe-area-inset-bottom, 0px))', backgroundColor: 'rgba(255,255,255,0.97)', borderTop: `1px solid ${LINE}`, zIndex: 20 }}>
        <div style={{ maxWidth: 640, margin: '0 auto' }}>
          <button onClick={handleSave} disabled={saving}
            style={{ width: '100%', backgroundColor: BLUE, color: '#fff', border: 'none', padding: 15, borderRadius: 999, cursor: saving ? 'default' : 'pointer', fontSize: 16, fontWeight: 800, opacity: saving ? 0.7 : 1 }}>
            {saving ? 'Inahifadhi...' : 'Hifadhi mipangilio'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default StoreSettings;
