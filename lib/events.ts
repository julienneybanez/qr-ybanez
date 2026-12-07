import { supabase } from './supabase';

export type EventStatus =
  | 'open'
  | 'closed';

export type EventDisplayStatus =
  | 'Upcoming'
  | 'Ongoing'
  | 'Ended'
  | 'Closed';

export type EventOptions = {
  audience_department: string | null; audience_course: string | null;
  audience_year: number | null; audience_section: string | null;
  is_required: boolean; checkpoint_mode: 'single' | 'in_out' | 'multi';
  venue_lat: number | null; venue_lng: number | null; venue_radius_m: number | null;
};
export const DEFAULT_EVENT_OPTIONS: EventOptions = {
  audience_department:null,audience_course:null,audience_year:null,audience_section:null,
  is_required:false,checkpoint_mode:'single',venue_lat:null,venue_lng:null,venue_radius_m:null,
};

export type Event = {
  eventId: string;
  title: string;
  venue: string;
  description: string;
  start: string;
  end: string;
  lateAfterMinutes: number;
  stampCollectionId?: string | null;
  options?: EventOptions;
};

export type EventUpdate = {
  title: string;
  venue: string;
  description: string;
  start: string;
  end: string;
  lateAfterMinutes: number;
  stampCollectionId?: string | null;
  options?: EventOptions;
};

export type CloudEvent = Partial<EventOptions> & {
  id: string;
  event_code: string;
  title: string;
  venue: string | null;
  description: string | null;
  status: EventStatus;
  start_time: string | null;
  end_time: string | null;
  late_after_minutes: number;
  stamp_collection_id?: string | null;
  created_by: string | null;
  created_at: string;
};

let studentEventsCache:
  | CloudEvent[]
  | null = null;

const teacherEventsCache =
  new Map<
    string,
    CloudEvent[]
  >();

export function peekStudentEvents() {
  return studentEventsCache;
}

export function peekTeacherEvents(
  teacherId: string
) {
  return (
    teacherEventsCache.get(
      teacherId
    ) ?? null
  );
}

export function clearEventCaches() {
  studentEventsCache = null;
  teacherEventsCache.clear();
}

function invalidateAfterMutation(
  teacherId: string
) {
  studentEventsCache = null;
  teacherEventsCache.clear();
}

export function getEventDisplayStatus(
  event: CloudEvent,
  now = Date.now()
): EventDisplayStatus {
  if (
    event.status === 'closed'
  ) {
    return 'Closed';
  }

  const startTime =
    event.start_time
      ? new Date(
          event.start_time
        ).getTime()
      : null;

  const endTime =
    event.end_time
      ? new Date(
          event.end_time
        ).getTime()
      : null;

  if (
    startTime !== null &&
    Number.isFinite(
      startTime
    ) &&
    now < startTime
  ) {
    return 'Upcoming';
  }

  if (
    endTime !== null &&
    Number.isFinite(
      endTime
    ) &&
    now > endTime
  ) {
    return 'Ended';
  }

  return 'Ongoing';
}

export async function createEvent(
  event: Event
): Promise<{
  data: CloudEvent | null;
  error: string | null;
}> {
  const {
    data: { user },
  } =
    await supabase.auth.getUser();

  if (!user) {
    return {
      data: null,
      error:
        'You must be signed in to create an event.',
    };
  }

  const { data, error } =
    await supabase
      .from('events')
      .insert({
        event_code:
          event.eventId,

        title:
          event.title,

        venue:
          event.venue ||
          null,

        description:
          event.description ||
          null,

        start_time:
          event.start ||
          null,

        end_time:
          event.end ||
          null,

        late_after_minutes:
          event.lateAfterMinutes,

        status: 'open',

        ...event.options,
        ...(event.stampCollectionId ? { stamp_collection_id: event.stampCollectionId } : {}),

        created_by:
          user.id,
      })
      .select('*')
      .single();

  if (!error) {
    invalidateAfterMutation(
      user.id
    );
  }

  return {
    data: data
      ? (data as CloudEvent)
      : null,

    error:
      error?.message ?? null,
  };
}

export async function updateEvent(
  eventId: string,
  updates: EventUpdate
): Promise<{
  data: CloudEvent | null;
  error: string | null;
}> {
  const {
    data: { user },
  } =
    await supabase.auth.getUser();

  if (!user) {
    return {
      data: null,

      error:
        'You must be signed in to update an event.',
    };
  }

  const { data, error } =
    await supabase
      .from('events')
      .update({
        title:
          updates.title,

        venue:
          updates.venue ||
          null,

        description:
          updates.description ||
          null,

        start_time:
          updates.start ||
          null,

        end_time:
          updates.end ||
          null,

        late_after_minutes:
          updates.lateAfterMinutes,
        ...updates.options,
        ...(updates.stampCollectionId !== undefined ? { stamp_collection_id: updates.stampCollectionId } : {}),
      })
      .eq('id', eventId)
      .select('*')
      .single();

  if (!error) {
    invalidateAfterMutation(
      user.id
    );
  }

  return {
    data: data
      ? (data as CloudEvent)
      : null,

    error:
      error?.message ?? null,
  };
}

export async function closeEvent(
  eventId: string
): Promise<{
  error: string | null;
}> {
  const {
    data: { user },
  } =
    await supabase.auth.getUser();

  if (!user) {
    return {
      error:
        'You must be signed in to close an event.',
    };
  }

  const { error } =
    await supabase
      .from('events')
      .update({
        status: 'closed',
      })
      .eq('id', eventId);

  if (!error) {
    invalidateAfterMutation(
      user.id
    );
  }

  return {
    error:
      error?.message ?? null,
  };
}

export async function getEventsByTeacher(
  teacherId: string
): Promise<CloudEvent[]> {
  const { data, error } =
    await supabase
      .from('events')
      .select('*')
      .eq(
        'created_by',
        teacherId
      )
      .order(
        'created_at',
        {
          ascending: false,
        }
      );

  if (
    error ||
    !data
  ) {
    return (
      teacherEventsCache.get(
        teacherId
      ) ?? []
    );
  }

  const rows =
    data as CloudEvent[];

  teacherEventsCache.set(
    teacherId,
    rows
  );

  return rows;
}

export async function getStudentEvents(): Promise<
  CloudEvent[]
> {
  const { data, error } =
    await supabase
      .from('events')
      .select('*')
      .eq(
        'status',
        'open'
      )
      .order(
        'start_time',
        {
          ascending: true,
          nullsFirst: false,
        }
      );

  if (
    error ||
    !data
  ) {
    return (
      studentEventsCache ??
      []
    );
  }

  studentEventsCache =
    data as CloudEvent[];

  return studentEventsCache;
}

export async function getEventByCode(
  code: string
): Promise<CloudEvent | null> {
  const { data, error } =
    await supabase
      .from('events')
      .select('*')
      .eq(
        'event_code',
        code
      )
      .maybeSingle();

  if (
    error ||
    !data
  ) {
    return null;
  }

  return data as CloudEvent;
}