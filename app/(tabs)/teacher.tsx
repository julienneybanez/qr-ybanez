import { DEFAULT_EVENT_OPTIONS, type EventOptions } from '@/lib/events';
import { optionsOf } from '@/lib/presense';
import type { AIDraft } from '@/lib/ai';
import {
  type DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { router, useFocusEffect } from 'expo-router';
import {
  useCallback,
  useState,
} from 'react';
import {
  Alert,
  Platform,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import EventDetailsModal from '@/components/events/EventDetailsModal';
import EventQRCodeCard from '@/components/teacher/EventQRCodeCard';
import TeacherEventForm, {
  type EditTarget,
  type MessageType,
} from '@/components/teacher/TeacherEventForm';
import TeacherEventList from '@/components/teacher/TeacherEventList';
import TeacherStateScreen from '@/components/teacher/TeacherStateScreen';
import { COLORS } from '@/constants/colors';
import { useAuth } from '@/lib/auth';
import {
  closeEvent,
  createEvent,
  getEventDisplayStatus,
  getEventsByTeacher,
  peekTeacherEvents,
  updateEvent,
  type CloudEvent,
} from '@/lib/events';
import { useCachedProfile } from '@/lib/profile-cache';

function parseEventDate(
  value: string | null,
  fallback: Date
) {
  if (!value) {
    return fallback;
  }

  const parsed = new Date(value);

  return Number.isNaN(parsed.getTime())
    ? fallback
    : parsed;
}

export default function TeacherScreen() {
  const { user } = useAuth();

  const {
    profile,
    loading: roleLoading,
  } = useCachedProfile(user?.id);

  const initialEvents = user
    ? peekTeacherEvents(user.id)
    : null;

  const [
    eventsLoading,
    setEventsLoading,
  ] = useState(
    initialEvents === null
  );

  const [events, setEvents] = useState<
    CloudEvent[]
  >(
    () => initialEvents ?? []
  );

  const [
    editingEvent,
    setEditingEvent,
  ] = useState<CloudEvent | null>(null);

  const [options,setOptions]=useState<EventOptions>(DEFAULT_EVENT_OPTIONS);
  const [title, setTitle] = useState('');
  const [eventId, setEventId] = useState('');
  const [venue, setVenue] = useState('');
  const [
    description,
    setDescription,
  ] = useState('');

  const [startDate, setStartDate] =
    useState(() => new Date());

  const [endDate, setEndDate] = useState(
    () =>
      new Date(
        Date.now() + 60 * 60 * 1000
      )
  );

  const [lateAfterMinutes, setLateAfterMinutes] =
    useState(15);

  const [editTarget, setEditTarget] =
    useState<EditTarget | null>(null);

  const [
    editingPart,
    setEditingPart,
  ] = useState<'date' | 'time'>('date');

  const [qrEvent, setQrEvent] =
    useState<CloudEvent | null>(null);

  const [viewEvent, setViewEvent] =
    useState<CloudEvent | null>(null);

  const [message, setMessage] =
    useState<string | null>(null);

  const [
    messageType,
    setMessageType,
  ] = useState<MessageType>('success');

  const [saving, setSaving] =
    useState(false);

  const loadTeacherEvents =
    useCallback(
      async (
        showInitialLoader = false
      ) => {
        if (!user) {
          return;
        }

        const cached =
          peekTeacherEvents(
            user.id
          );

        if (cached) {
          setEvents(cached);
          setEventsLoading(false);
        } else if (
          showInitialLoader
        ) {
          setEventsLoading(true);
        }

        const rows =
          await getEventsByTeacher(
            user.id
          );

        setEvents(rows);
        setEventsLoading(false);
      },
      [user]
    );

  useFocusEffect(
    useCallback(() => {
      if (
        profile?.role !==
        'teacher'
      ) {
        return;
      }

      void loadTeacherEvents(true);
    }, [
      profile?.role,
      loadTeacherEvents,
    ])
  );

  const applyDraft=(draft:AIDraft)=>{
    setEditingEvent(null);setTitle(draft.title);setEventId(draft.eventCode);setVenue(draft.venue);setDescription(draft.description);
    if(draft.start)setStartDate(new Date(draft.start));
    if(draft.end)setEndDate(new Date(draft.end));
    setLateAfterMinutes(draft.lateAfterMinutes);
    setOptions({...DEFAULT_EVENT_OPTIONS,audience_department:draft.department||null,audience_course:draft.course||null,audience_year:draft.year||null,audience_section:draft.section||null,is_required:draft.required,checkpoint_mode:draft.checkpointMode});
    setMessageType('success');setMessage('AI draft generated. Review every field, especially dates and eligibility. '+draft.warnings.join(' '));
  };
  const isAndroid =
    Platform.OS === 'android';

  const resetForm = () => {
    const now = new Date();

    setEditingEvent(null);
    setOptions(DEFAULT_EVENT_OPTIONS);
    setTitle('');
    setEventId('');
    setVenue('');
    setDescription('');
    setStartDate(now);

    setEndDate(
      new Date(
        now.getTime() +
          60 * 60 * 1000
      )
    );

    setLateAfterMinutes(15);
    setEditTarget(null);
    setEditingPart('date');
  };

  const openPicker = (target: EditTarget, part: 'date' | 'time') => {
    setMessage(null);
    setEditingPart(part);
    setEditTarget(target);
  };

  const closePicker = () => {
    setEditTarget(null);
  };

  const onPickerChange = (event: DateTimePickerEvent, selected?: Date) => {
    if (!editTarget) return;

    if (event.type === 'dismissed' || !selected) {
      if (isAndroid) closePicker();
      return;
    }

    const current = editTarget === 'start' ? startDate : endDate;
    const next = new Date(current);

    if (editingPart === 'date') {
      next.setFullYear(
        selected.getFullYear(),
        selected.getMonth(),
        selected.getDate()
      );
    } else {
      next.setHours(selected.getHours(), selected.getMinutes(), 0, 0);
    }

    if (editTarget === 'start') {
      setStartDate(next);
    } else {
      setEndDate(next);
    }

    // Android has separate native Date and Time dialogs. Each closes
    // on selection, so either control can reopen its own picker reliably.
    // iOS keeps the spinner open until the user taps Done.
    if (isAndroid) closePicker();
  };

  const handleQuickEnd = (
    ms: number
  ) => {
    setMessage(null);

    setEndDate(
      new Date(
        startDate.getTime() + ms
      )
    );
  };

  const validateForm = () => {
    if (
      !title.trim() ||
      !eventId.trim()
    ) {
      setMessageType('error');
      setMessage(
        'Event title and code are required.'
      );

      return false;
    }

    if (!venue.trim()) {
      setMessageType('error');
      setMessage(
        'Venue is required.'
      );

      return false;
    }

    if (
      endDate.getTime() <=
      startDate.getTime()
    ) {
      setMessageType('error');
      setMessage(
        'End time must be after start time.'
      );

      return false;
    }

    return true;
  };

  const handleSaveEvent = async () => {
    setMessage(null);

    if (!validateForm()) {
      return;
    }

    setSaving(true);

    if (editingEvent) {
      const { data, error } =
        await updateEvent(
          editingEvent.id,
          {
            title: title.trim(),
            venue: venue.trim(),
            description:
              description.trim(),
            start:
              startDate.toISOString(),
            end:
              endDate.toISOString(),

            lateAfterMinutes, options,
          }
        );

      setSaving(false);

      if (error || !data) {
        setMessageType('error');
        setMessage(
          error ||
            'Could not update the event.'
        );

        return;
      }

      setMessageType('success');
      setMessage('Event updated.');
      setQrEvent(data);

      resetForm();
      await loadTeacherEvents();
      return;
    }

    const { data, error } =
      await createEvent({
        eventId: eventId.trim(),
        title: title.trim(),
        venue: venue.trim(),
        description:
          description.trim(),
        start:
          startDate.toISOString(),
        end:
          endDate.toISOString(),

        lateAfterMinutes, options,
      });

    setSaving(false);

    if (error || !data) {
      setMessageType('error');

      if (
        error
          ?.toLowerCase()
          .includes('duplicate') ||
        error
          ?.toLowerCase()
          .includes('unique')
      ) {
        setMessage(
          'That event code is already in use.'
        );
      } else {
        setMessage(
          error ||
            'Could not save the event.'
        );
      }

      return;
    }

    setMessageType('success');
    setMessage(
      'Event saved. Your QR code is ready below.'
    );
    setQrEvent(data);

    await loadTeacherEvents();
  };

  const handleEdit = (
    event: CloudEvent
  ) => {
    const now = new Date();

    const fallbackEnd = new Date(
      now.getTime() +
        60 * 60 * 1000
    );

    setEditingEvent(event);
    setOptions(optionsOf(event));
    setEventId(event.event_code);
    setTitle(event.title);
    setVenue(event.venue ?? '');
    setDescription(
      event.description ?? ''
    );

    setLateAfterMinutes(
      event.late_after_minutes ?? 15
    );

    setStartDate(
      parseEventDate(
        event.start_time,
        now
      )
    );

    setEndDate(
      parseEventDate(
        event.end_time,
        fallbackEnd
      )
    );

    setQrEvent(null);
    setMessage(null);
    setEditTarget(null);
  };

  const handleShowQr = (
    event: CloudEvent
  ) => {
    const displayStatus =
      getEventDisplayStatus(event);

    if (
      displayStatus === 'Closed' ||
      displayStatus === 'Ended'
    ) {
      setMessageType('error');
      setMessage(
        displayStatus === 'Closed'
          ? 'Closed events cannot accept attendance.'
          : 'Ended events can no longer accept attendance.'
      );

      return;
    }

    setQrEvent(event);
    setMessage(null);
  };

  const handleCloseEvent = (
    event: CloudEvent
  ) => {
    Alert.alert(
      'Close event?',
      event.title + ' will stop accepting attendance scans.',
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Close Event',
          style: 'destructive',
          onPress: async () => {
            const { error } =
              await closeEvent(
                event.id
              );

            if (error) {
              setMessageType(
                'error'
              );
              setMessage(
                'Could not close the event.'
              );
              return;
            }

            if (
              qrEvent?.id ===
              event.id
            ) {
              setQrEvent(null);
            }

            setMessageType(
              'success'
            );
            setMessage(
              'Event closed.'
            );

            await loadTeacherEvents();
          },
        },
      ]
    );
  };

  if (roleLoading) {
    return (
      <TeacherStateScreen loading />
    );
  }

  if (
    profile?.role !== 'teacher'
  ) {
    return <TeacherStateScreen />;
  }

  return (
    <SafeAreaView
      style={styles.safeArea}
      edges={['top']}
    >
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <TeacherEventForm
          options={options} onOptionsChange={setOptions} onAIDraft={applyDraft}
          editingEvent={editingEvent}
          title={title}
          eventId={eventId}
          venue={venue}
          description={description}
          startDate={startDate}
          endDate={endDate}
          lateAfterMinutes={lateAfterMinutes}
          editTarget={editTarget}
          editingPart={editingPart}
          isAndroid={isAndroid}
          saving={saving}
          message={message}
          messageType={messageType}
          onTitleChange={setTitle}
          onEventIdChange={setEventId}
          onVenueChange={setVenue}
          onDescriptionChange={setDescription}
          onLateAfterMinutesChange={setLateAfterMinutes}
          onOpenPicker={openPicker}
          onPickerChange={onPickerChange}
          onClosePicker={closePicker}
          onQuickEnd={handleQuickEnd}
          onSave={() => {
            void handleSaveEvent();
          }}
          onCancel={resetForm}
        />

        {qrEvent ? (
          <EventQRCodeCard
            event={qrEvent}
          />
        ) : null}

        <TeacherEventList
          events={events}
          loading={eventsLoading}
          onView={setViewEvent}
          onEdit={handleEdit}
          onShowQr={handleShowQr}
          onClose={handleCloseEvent}
        />
      </ScrollView>

      <EventDetailsModal
        visible={!!viewEvent}
        event={viewEvent}
        onClose={() => setViewEvent(null)}
        onViewAttendance={() => {
          if (!viewEvent) return;
          const id = viewEvent.id;
          setViewEvent(null);
          router.push({ pathname: '/history', params: { eventId: id } });
        }}
        onShowQr={() => {
          if (!viewEvent) return;
          handleShowQr(viewEvent);
          setViewEvent(null);
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: COLORS.navy,
  },
  container: {
    flex: 1,
    backgroundColor: COLORS.background,
  },
  content: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 36,
  },
});
