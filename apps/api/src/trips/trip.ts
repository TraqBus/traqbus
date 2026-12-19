export type SchoolActor = {
  userId: string;
  schoolId: string;
  role: 'dispatcher' | 'crew' | 'guardian';
  office?: 'admin' | 'transport' | 'viewer'; // dispatchers only (ADR 0019)
};

export type GuardianLink = {
  schoolId: string;
  guardianId: string;
  studentId: string;
};

type TripPlan = {
  id: string;
  schoolId: string;
  crewId: string;
  studentIds: readonly string[];
};

export type Fix = {
  sequence: number;
  latitude: number;
  longitude: number;
  capturedAt: number;
};

export class Trip {
  readonly id: string;
  readonly #schoolId: string;
  readonly #crewId: string;
  readonly #studentIds: ReadonlySet<string>;
  #status: 'scheduled' | 'active' | 'completed' = 'scheduled';
  readonly #fixes = new Map<number, Fix>();
  #latest: Fix | undefined;

  private constructor(plan: TripPlan) {
    this.id = plan.id;
    this.#schoolId = plan.schoolId;
    this.#crewId = plan.crewId;
    this.#studentIds = new Set(plan.studentIds);
  }

  static publish(actor: SchoolActor, plan: TripPlan): Trip {
    if (actor.role !== 'dispatcher' || actor.schoolId !== plan.schoolId) {
      throw new Error('Trip access denied');
    }
    return new Trip(plan);
  }

  start(actor: SchoolActor): void {
    this.#requireAssignedCrew(actor);
    if (this.#status === 'completed') throw new Error('Trip already completed');
    this.#status = 'active';
  }

  end(actor: SchoolActor): void {
    this.#requireAssignedCrew(actor);
    if (this.#status === 'scheduled') throw new Error('Trip has not started');
    this.#status = 'completed';
  }

  recordFix(actor: SchoolActor, fix: Fix): 'recorded' | 'duplicate' {
    this.#requireAssignedCrew(actor);
    if (!isValidFix(fix)) throw new Error('Invalid location fix');

    const previous = this.#fixes.get(fix.sequence);
    if (previous) {
      if (!sameFix(previous, fix)) {
        throw new Error('Conflicting location retry');
      }
      return 'duplicate';
    }
    if (this.#status !== 'active') throw new Error('Trip is not active');

    const accepted = { ...fix };
    this.#fixes.set(fix.sequence, accepted);
    if (!this.#latest || accepted.sequence > this.#latest.sequence) this.#latest = accepted;
    return 'recorded';
  }

  viewForGuardian(
    actor: SchoolActor, studentId: string, activeLinks: readonly GuardianLink[],
  ): { status: 'scheduled' | 'active' | 'completed'; latest: Fix | undefined } | undefined {
    const hasLink = activeLinks.some(link => link.schoolId === this.#schoolId &&
      link.guardianId === actor.userId && link.studentId === studentId);
    if (actor.role !== 'guardian' || actor.schoolId !== this.#schoolId ||
      !this.#studentIds.has(studentId) || !hasLink) return undefined;
    return {
      status: this.#status,
      latest: this.#status === 'active' && this.#latest ? { ...this.#latest } : undefined,
    };
  }

  #requireAssignedCrew(actor: SchoolActor): void {
    if (actor.role !== 'crew' || actor.schoolId !== this.#schoolId || actor.userId !== this.#crewId) {
      throw new Error('Trip access denied');
    }
  }
}

export function isValidFix(fix: Fix): boolean {
  return Number.isSafeInteger(fix.sequence) && fix.sequence >= 1 &&
    Number.isSafeInteger(fix.capturedAt) && fix.capturedAt >= 0 &&
    Number.isFinite(fix.latitude) && Math.abs(fix.latitude) <= 90 &&
    Number.isFinite(fix.longitude) && Math.abs(fix.longitude) <= 180;
}

export function sameFix(a: Fix, b: Fix): boolean {
  return a.sequence === b.sequence && a.latitude === b.latitude &&
    a.longitude === b.longitude && a.capturedAt === b.capturedAt;
}
