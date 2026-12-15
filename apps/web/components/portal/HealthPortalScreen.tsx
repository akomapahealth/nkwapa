'use client';

import { glucoseUnitLabel, weightUnitLabel } from '@/lib/measurement-entry';
import {
  formatGlucose,
  formatWeight,
  weightFromKg,
  type BodyMeasureUnit,
} from '@nkwapa/db/measurement-units';

import Link from 'next/link';
import { useState } from 'react';
import { Activity, ArrowRight, HeartPulse, Scale, Syringe } from 'lucide-react';
import { useBootstrap, useClinicUnits } from '@/lib/bootstrap-context';
import {
  fetchLegacySelfReports,
  fetchMeasurements,
  fetchPatientTrends,
  fetchPortalMe,
  formatMeasurementLabel,
  formatMeasurementValue,
  formatPortalDate,
  getPortalClinicId,
  getPortalClinicName,
  type BloodPressureTrendPoint,
  type GlucoseTrendPoint,
  type LegacySelfReport,
  type MeasurementRecord,
  type PatientTrendsResponse,
  type PortalMeResponse,
} from '@/lib/patient-portal';
import {
  TREND_RANGE_OPTIONS,
  buildBloodPressureTrendData,
  buildGlucoseTrendData,
  formatTrendLabel,
  formatTrendRangeFrom,
  getLatestBloodPressureTrend,
  getLatestGlucoseTrend,
  readTrendNumber,
  type TrendRangeDays,
} from '@/lib/patient-trends';
import { AppMetricCard, AppMetricGroup } from '@/components/app-shell/AppMetricCard';
import { SegmentedControl } from '@/components/app-shell/SegmentedControl';
import { EmptyState, SectionSkeleton } from '@/components/feedback/AppState';
import { ResourceState } from '@/components/feedback/ResourceState';
import { MeasurementTrendChart } from '@/components/portal/MeasurementTrendChart';
import {
  PORTAL_HERO_GRID,
  PortalFact,
  PortalHero,
  PortalPanel,
} from '@/components/portal/PortalPanels';
import { PortalLinkRequiredState } from '@/components/portal/PortalLinkRequiredState';
import { PORTAL_NO_SAVED_COPY, PORTAL_OFFLINE_DETAIL } from '@/components/portal/PortalWriteGate';
import { usePortalResource } from '@/components/portal/use-portal-resource';
import { minimisePortalMe } from '@/lib/portal-cache';
import { RouteGuard } from '@/components/RouteGuard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

interface HealthData {
  me: PortalMeResponse;
  measurements: MeasurementRecord[];
  history: LegacySelfReport[];
  trends: PatientTrendsResponse;
}

function getLatestMeasurement(measurements: MeasurementRecord[], type: MeasurementRecord['type']) {
  return measurements.find((measurement) => measurement.type === type) ?? null;
}

function buildWeightTrendData(measurements: MeasurementRecord[], bodyUnit: BodyMeasureUnit) {
  return measurements
    .filter((measurement) => measurement.type === 'WEIGHT')
    .slice()
    .reverse()
    .map((measurement) => ({
      label: formatTrendLabel(measurement.recordedAt),
      weight: (() => {
        const kg = readTrendNumber(measurement.payload.kg);
        return kg == null ? null : weightFromKg(kg, bodyUnit);
      })(),
    }));
}

function latestWeightLabel(measurement: MeasurementRecord | null) {
  if (!measurement) return 'No readings yet';
  return `Recorded ${formatPortalDate(measurement.recordedAt)}`;
}

function readingSource(source: string) {
  return source === 'ENCOUNTER' ? 'clinic visit' : 'home reading';
}

function latestBpLabel(point: BloodPressureTrendPoint | null) {
  if (!point) return 'No readings yet';
  return `Recorded ${formatPortalDate(point.t)} • ${readingSource(point.source)}`;
}

function latestGlucoseLabel(point: GlucoseTrendPoint | null) {
  if (!point) return 'No readings yet';
  return `Recorded ${formatPortalDate(point.t)} • ${readingSource(point.source)}`;
}

const FOLLOW_UP_PHRASES: Array<[keyof PatientTrendsResponse['followUp'], string]> = [
  ['requested', 'requested'],
  ['confirmed', 'confirmed'],
  ['completed', 'completed'],
  ['noShow', 'missed'],
  ['closed', 'closed'],
];

/** Visit counts said in words, in the description, rather than five boxed numbers. */
function describeFollowUp(followUp: PatientTrendsResponse['followUp'], rangeDays: number) {
  const parts = FOLLOW_UP_PHRASES.filter(([key]) => followUp[key] > 0).map(
    ([key, phrase]) => `${followUp[key]} ${phrase}`,
  );
  return parts.length
    ? `Your appointment requests and visits over the last ${rangeDays} days: ${parts.join(', ')}.`
    : `No appointment requests or visits in the last ${rangeDays} days.`;
}

export function HealthPortalScreen() {
  const bootstrap = useBootstrap()?.bootstrap ?? null;
  const clinicId = getPortalClinicId(bootstrap);
  const clinicName = getPortalClinicName(bootstrap, clinicId);
  const units = useClinicUnits(clinicId);

  const [rangeDays, setRangeDays] = useState<TrendRangeDays>(90);

  const health = usePortalResource<HealthData>({
    resourceKey: `${clinicId ?? 'no-clinic'}:${rangeDays}`,
    enabled: Boolean(clinicId),
    errorMessage: 'Your health history could not be loaded.',
    fetcher: async (getToken) => {
      const from = formatTrendRangeFrom(rangeDays);
      const [me, measurements, history, trends] = await Promise.all([
        fetchPortalMe(clinicId!, getToken),
        fetchMeasurements(clinicId!, getToken, { from }),
        fetchLegacySelfReports(clinicId!, getToken),
        fetchPatientTrends(clinicId!, getToken, { from }),
      ]);
      return { me, measurements, history, trends };
    },
    cache: {
      view: 'health',
      variant: String(rangeDays),
      patientIdOf: (data) => data.me.patient.id,
      minimise: (data) => ({ ...data, me: minimisePortalMe(data.me) }),
    },
  });

  if (health.isLinkMissing && !health.isInitialLoading) {
    return (
      <RouteGuard requiredPermission="PATIENT.PORTAL.READ_SELF">
        <div className="space-y-6">
          <PortalLinkRequiredState clinicName={clinicName} />
        </div>
      </RouteGuard>
    );
  }

  return (
    <RouteGuard requiredPermission="PATIENT.PORTAL.READ_SELF">
      <div className="space-y-6">
        <section className={PORTAL_HERO_GRID}>
          <PortalHero
            clinicName={clinicName}
            title="Your health readings"
            description="Your readings over time. Share new ones with your care team."
            contentClassName="flex flex-wrap gap-3"
          >
            <Button asChild>
              <Link href="/portal/self-reports/new?type=bp">
                Log blood pressure
                <ArrowRight aria-hidden="true" className="h-4 w-4" />
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/portal/self-reports/new?type=glucose">Log glucose</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/portal/self-reports/new?type=weight">Log weight</Link>
            </Button>
          </PortalHero>

          <PortalPanel
            title="Time window"
            description="Choose how far back to look."
            contentClassName="space-y-4"
          >
            <SegmentedControl
              label="Time window"
              value={String(rangeDays)}
              onChange={(value) => setRangeDays(Number(value) as TrendRangeDays)}
              options={TREND_RANGE_OPTIONS.map((days) => ({
                value: String(days),
                label: `${days} days`,
              }))}
            />
            <p className="text-sm leading-6 text-muted-foreground">
              We’re showing readings from the last {rangeDays} days so you can compare recent
              changes at a glance.
            </p>
          </PortalPanel>
        </section>

        <ResourceState
          state={health}
          skeleton={<SectionSkeleton lines={3} className="p-6" />}
          errorTitle="Your health history could not be loaded"
          offlineDescription={PORTAL_NO_SAVED_COPY}
          offlineDetail={PORTAL_OFFLINE_DETAIL}
        >
          {({ me, measurements, history, trends }) => {
            const latestBp = getLatestBloodPressureTrend(trends.bp ?? []);
            const latestGlucose = getLatestGlucoseTrend(trends.glucose ?? []);
            const latestWeight = getLatestMeasurement(measurements, 'WEIGHT');
            const bpTrend = buildBloodPressureTrendData(trends.bp ?? []);
            const glucoseTrend = buildGlucoseTrendData(trends.glucose ?? [], units.glucoseUnit);
            const weightTrend = buildWeightTrendData(measurements, units.bodyUnit);
            const followUp = trends.followUp;

            // With nothing logged yet, three 'No reading yet' figures and three empty charts
            // only repeat Past readings' one empty state, which carries the action.
            const nothingYet =
              !latestBp &&
              !latestGlucose &&
              !latestWeight &&
              !bpTrend.length &&
              !glucoseTrend.length &&
              !weightTrend.length &&
              !history.length;
            return (
              <div className="space-y-6">
                {nothingYet ? null : (
                  <AppMetricGroup>
                    <AppMetricCard
                      icon={HeartPulse}
                      title="Blood pressure"
                      value={latestBp ? `${latestBp.sys}/${latestBp.dia} mmHg` : 'No reading yet'}
                      detail={latestBpLabel(latestBp)}
                    />
                    <AppMetricCard
                      icon={Syringe}
                      title="Glucose"
                      value={
                        formatGlucose(latestGlucose?.value, units.glucoseUnit) ?? 'No reading yet'
                      }
                      detail={latestGlucoseLabel(latestGlucose)}
                    />
                    <AppMetricCard
                      icon={Scale}
                      title="Weight"
                      value={
                        latestWeight
                          ? (formatWeight(
                              readTrendNumber(latestWeight.payload.kg),
                              units.bodyUnit,
                            ) ?? '—')
                          : 'No reading yet'
                      }
                      detail={latestWeightLabel(latestWeight)}
                    />
                  </AppMetricGroup>
                )}

                {me.recommendations && (
                  <PortalPanel
                    title="Care team guidance"
                    description="The latest advice from your care team."
                    contentClassName="grid gap-4 md:grid-cols-3"
                  >
                    <PortalFact
                      label="Follow-up"
                      value={formatPortalDate(me.recommendations.followUpDate)}
                    />
                    <PortalFact
                      label="Support provided"
                      value={
                        me.recommendations.counselingGiven ||
                        me.recommendations.medicationPrescribed ? (
                          <span className="flex flex-wrap gap-2">
                            {me.recommendations.counselingGiven && (
                              <Badge variant="secondary">Counseling</Badge>
                            )}
                            {me.recommendations.medicationPrescribed && (
                              <Badge variant="secondary">Medication</Badge>
                            )}
                          </span>
                        ) : (
                          'No care actions listed'
                        )
                      }
                      valueClassName="font-normal text-muted-foreground"
                    />
                    <PortalFact
                      label="Notes"
                      value={
                        me.recommendations.carePlanNotes || 'No care plan notes were shared yet.'
                      }
                      valueClassName="font-normal leading-6 text-muted-foreground"
                    />
                  </PortalPanel>
                )}

                <PortalPanel
                  title="Follow-up activity"
                  description={describeFollowUp(followUp, rangeDays)}
                />

                {nothingYet ? null : (
                  <section className="grid gap-4 lg:grid-cols-2">
                    <h2 className="type-section-title lg:col-span-2">Reading trends</h2>
                    <div className="lg:col-span-2">
                      <MeasurementTrendChart
                        title="Blood pressure trend"
                        description="Blood pressure readings from your clinic and from home."
                        emptyMessage="Add a blood pressure reading to start building your trend line."
                        valueSuffix=" mmHg"
                        lines={[
                          { key: 'systolic', label: 'Systolic', color: 'hsl(var(--chart-1))' },
                          { key: 'diastolic', label: 'Diastolic', color: 'hsl(var(--chart-2))' },
                        ]}
                        data={bpTrend}
                      />
                    </div>
                    <MeasurementTrendChart
                      title="Glucose trend"
                      description="Blood sugar readings from your clinic and from home."
                      emptyMessage="Log a glucose reading to see your trend."
                      valueSuffix={` ${glucoseUnitLabel(units.glucoseUnit)}`}
                      lines={[{ key: 'glucose', label: 'Glucose', color: 'hsl(var(--chart-2))' }]}
                      data={glucoseTrend}
                    />
                    <MeasurementTrendChart
                      title="Weight trend"
                      description="Track steady changes in weight over time."
                      emptyMessage="Log your weight to start a trend."
                      valueSuffix={` ${weightUnitLabel(units.bodyUnit)}`}
                      lines={[{ key: 'weight', label: 'Weight', color: 'hsl(var(--chart-3))' }]}
                      data={weightTrend}
                    />
                  </section>
                )}

                <PortalPanel
                  title="Past readings"
                  description="See the readings you have shared."
                  action={
                    <Button asChild variant="outline" size="default">
                      <Link href="/portal/self-reports/new">Log a reading</Link>
                    </Button>
                  }
                >
                  {history.length === 0 ? (
                    <EmptyState
                      icon={Activity}
                      title="No readings yet"
                      description="Start by logging a blood pressure, glucose, or weight reading."
                      action={
                        <Button asChild>
                          <Link href="/portal/self-reports/new">Log a reading</Link>
                        </Button>
                      }
                    />
                  ) : (
                    <div className="space-y-3">
                      {history.slice(0, 12).map((entry) => (
                        <div
                          key={entry.id}
                          className="flex flex-col gap-3 border-b border-border py-3 md:flex-row md:items-center md:justify-between"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge variant="outline">{formatMeasurementLabel(entry.type)}</Badge>
                              <span className="text-sm font-medium tabular-nums text-foreground">
                                {formatMeasurementValue(entry, units)}
                              </span>
                            </div>
                            <p className="text-sm leading-6 text-muted-foreground">
                              {entry.notes?.trim() || 'No notes for this reading.'}
                            </p>
                          </div>
                          <div className="text-sm tabular-nums text-muted-foreground">
                            {formatPortalDate(entry.recordedAt)}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </PortalPanel>
              </div>
            );
          }}
        </ResourceState>
      </div>
    </RouteGuard>
  );
}
