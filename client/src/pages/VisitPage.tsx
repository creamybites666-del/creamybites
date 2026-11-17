import { BadgeCheck, Clock, Mail, MapPin, MessageCircle, Navigation, Phone } from 'lucide-react';
import { useApi } from '../hooks/useApi';
import { useDocumentTitle } from '../hooks/useDom';
import type { SiteData } from '../services/types';
import { BUSINESS } from '../utils/business';

export default function VisitPage() {
  useDocumentTitle('Find Us');
  const { data, error } = useApi<SiteData>('/api/content/site', { staleMs: 60_000 });
  const visit = data?.visit;
  const address = visit?.address || BUSINESS.address;
  const mapQuery = visit?.mapQuery || visit?.address || BUSINESS.mapQuery;
  const directions = visit?.directionsUrl || `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(mapQuery)}`;
  const whatsappDigits = visit?.whatsapp?.replace(/\D/g, '') || BUSINESS.whatsappNumber;
  const whatsappUrl = visit?.whatsapp
    ? `https://wa.me/${whatsappDigits.length === 10 ? `91${whatsappDigits}` : whatsappDigits}`
    : BUSINESS.whatsappUrl;
  const whatsappLabel = visit?.whatsapp || BUSINESS.whatsappNumber;

  return (
    <div className="page-container flex flex-col gap-5 pt-4 lg:pt-8">
      <header>
        <p className="premium-eyebrow">{BUSINESS.service}</p>
        <h1 className="page-title mt-1">Find Creamy Bites</h1>
        <p className="mt-1 text-muted">{BUSINESS.products.join(' · ')} · {BUSINESS.delivery}</p>
      </header>

      {Boolean(error && !data) && <p role="status" className="text-[13px] text-muted">Showing the saved store details while live details are unavailable.</p>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.2fr)] lg:items-stretch">
        <div className="flex flex-col gap-3">
          <section className="card flex gap-3 p-4 phone:p-5" aria-labelledby="addr-heading">
            <MapPin size={21} className="mt-0.5 flex-none text-strawberry-ink" aria-hidden="true" />
            <div>
              <h2 id="addr-heading" className="font-sans text-[15px] font-bold">Nearby landmark</h2>
              <address className="mt-0.5 whitespace-pre-line text-muted-strong not-italic">{address}</address>
              <p className="mt-1 text-[13px] text-muted">{BUSINESS.delivery}</p>
            </div>
          </section>

          <section className="card flex items-center gap-3 p-4 phone:p-5" aria-label="Food safety certification">
            <BadgeCheck size={22} className="flex-none text-[#9b7631]" aria-hidden="true" />
            <div>
              <h2 className="font-sans text-[15px] font-bold">{BUSINESS.certification}</h2>
              <p className="mt-0.5 text-[13px] text-muted">Cakes, desserts and cookies made with care.</p>
            </div>
          </section>

          {(visit?.hours ?? []).length > 0 && (
            <section className="card flex gap-3 p-4 phone:p-5" aria-labelledby="hours-heading">
              <Clock size={20} className="mt-0.5 flex-none text-strawberry-ink" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <h2 id="hours-heading" className="font-sans text-[15px] font-bold">Opening hours</h2>
                <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[14px]">
                  {visit!.hours.map((hour, index) => (
                    <div key={index} className="contents">
                      <dt className="text-muted-strong">{hour.label}</dt>
                      <dd className="text-right font-semibold">{hour.value}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </section>
          )}

          <div className="grid grid-cols-1 gap-2 xs:grid-cols-2">
            <a href={directions} target="_blank" rel="noopener noreferrer" className="btn btn-primary btn-lg">
              <Navigation size={18} aria-hidden="true" /> Directions
            </a>
            <a href={whatsappUrl} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-lg">
              <MessageCircle size={18} aria-hidden="true" /> WhatsApp · {whatsappLabel}
            </a>
            {visit?.phone && (
              <a href={`tel:${visit.phone.replace(/[^\d+]/g, '')}`} className="btn btn-secondary btn-lg">
                <Phone size={18} aria-hidden="true" /> Call us
              </a>
            )}
            {visit?.email && (
              <a href={`mailto:${visit.email}`} className="btn btn-secondary btn-lg">
                <Mail size={18} aria-hidden="true" /> Email
              </a>
            )}
          </div>
        </div>

        <div className="card min-h-[280px] overflow-hidden phone:min-h-[340px] lg:min-h-[460px]">
          <iframe
            title={`Map showing ${address}`}
            src={`https://www.google.com/maps?q=${encodeURIComponent(mapQuery)}&output=embed`}
            className="block h-full min-h-[280px] w-full border-0 phone:min-h-[340px] lg:min-h-[460px]"
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
      </div>
    </div>
  );
}
