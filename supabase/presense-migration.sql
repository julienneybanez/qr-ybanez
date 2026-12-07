-- Presense additive migration. Apply once, AFTER the secure attendance, duplicate feedback and passport migrations.
-- Test on a staging database first. Existing profiles and attendance records are retained.
begin;
alter table public.profiles add column verification_status text not null default 'pending' check (verification_status in ('pending','verified','rejected'));
alter table public.profiles add column privacy_acknowledged_at timestamptz;
update public.profiles set verification_status='verified' where role='admin';
-- Existing teachers and students require review rather than silently trusting self-selected roles.
create table public.school_roster (
  student_number text primary key check (length(trim(student_number))>0),
  school_email text not null unique check (school_email=lower(trim(school_email))),
  full_name text not null,
  department text not null,
  course text not null,
  year_level integer not null check (year_level between 1 and 10),
  section text not null,
  active boolean not null default true
);
alter table public.school_roster enable row level security;
create policy roster_admin on public.school_roster for all to authenticated using(public.is_admin()) with check(public.is_admin());
grant select,insert,update,delete on public.school_roster to authenticated;
revoke insert on public.profiles from authenticated,anon;
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  requested_role text;
  requested_student_id text;
begin

  if coalesce(new.raw_user_meta_data->>'privacy_acknowledged','false')<>'true' then raise exception 'Privacy notice acknowledgement required.'; end if;

  requested_role :=
    case
      when new.raw_user_meta_data ->> 'role'
        in (
          'student',
          'teacher'
        )
      then
        new.raw_user_meta_data ->> 'role'

      else
        'student'
    end;


  requested_student_id :=
    nullif(
      trim(
        new.raw_user_meta_data ->> 'student_id'
      ),
      ''
    );


  -- Students must have a Student ID.
  if requested_role = 'student'
     and requested_student_id is null then

    raise exception
      'Student ID is required for student accounts.';

  end if;


  if requested_role='student' and not exists(select 1 from public.school_roster where student_number=requested_student_id and school_email=lower(new.email) and active) then raise exception 'Student ID and school email must match the authorized roster.'; end if;

  -- Teachers never use a Student ID.
  if requested_role = 'teacher' then
    requested_student_id := null;
  end if;


  insert into public.profiles (
    id,
    email,
    full_name,
    role,
    student_id,
    privacy_acknowledged_at
  )
  values (
    new.id,

    new.email,

    nullif(
      trim(
        new.raw_user_meta_data ->> 'full_name'
      ),
      ''
    ),

    requested_role,

    requested_student_id,
    clock_timestamp()
  );


  return new;

end;
$$;

create or replace function public.presense_verified(p_id uuid)
returns boolean language sql stable security definer set search_path=public
as $$
 select exists(select 1 from public.profiles p join auth.users u on u.id=p.id
 where p.id=p_id and p.verification_status='verified' and u.email_confirmed_at is not null
 and (p.role in ('teacher','admin') or exists(select 1 from public.school_roster r
 where r.student_number=p.student_id and r.school_email=lower(u.email) and r.active)));
$$;
revoke all on function public.presense_verified(uuid) from public,anon,authenticated;
-- Administrative powers require verified email and a verified Admin profile.
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path=public as $$
 select exists(select 1 from public.profiles p join auth.users u on u.id=p.id where p.id=auth.uid() and p.role='admin' and p.verification_status='verified' and u.email_confirmed_at is not null);
$$;
create or replace function public.presense_my_verified()
returns boolean language sql stable security definer set search_path=public as $$select public.presense_verified(auth.uid())$$;
revoke all on function public.presense_my_verified() from public,anon;
grant execute on function public.presense_my_verified() to authenticated;
create or replace function public.presense_profile_guard()
returns trigger language plpgsql set search_path=public as $$
begin
 if auth.uid() is not null and not public.is_admin() then
   if new.privacy_acknowledged_at is distinct from old.privacy_acknowledged_at or new.verification_status is distinct from old.verification_status or new.student_id is distinct from old.student_id or new.email is distinct from old.email or new.role is distinct from old.role then
     raise exception 'Identity details and verification can only be changed by an administrator.';
   end if;
 end if;
 if new.role is distinct from old.role or new.student_id is distinct from old.student_id or new.email is distinct from old.email then
   new.verification_status := 'pending';
 end if;
 return new;
end;$$;
create trigger presense_profile_guard before update on public.profiles for each row execute function public.presense_profile_guard();

create or replace function public.presense_review_account(p_id uuid,p_approve boolean)
returns void language plpgsql security definer set search_path=public as $$
declare p public.profiles%rowtype;
begin
 if not public.is_admin() or auth.uid()=p_id then raise exception 'Not authorized.'; end if;
 select * into p from public.profiles where id=p_id for update;
 if not found or p.role='admin' then raise exception 'Account not eligible for this review.'; end if;
 if p_approve and not exists(select 1 from auth.users u where u.id=p.id and u.email_confirmed_at is not null and (p.role='teacher' or exists(select 1 from public.school_roster r where r.student_number=p.student_id and r.school_email=lower(u.email) and r.active))) then
   raise exception 'Confirm email and match the student to the active school roster first.';
 end if;
 update public.profiles set verification_status=case when p_approve then 'verified' else 'rejected' end where id=p_id;
 insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'account_verification','profile',p_id::text,jsonb_build_object('approved',p_approve));
end;$$;
revoke all on function public.presense_review_account(uuid,boolean) from public,anon;
grant execute on function public.presense_review_account(uuid,boolean) to authenticated;

alter table public.events
 add column audience_department text,
 add column audience_course text,
 add column audience_year integer check(audience_year between 1 and 10),
 add column audience_section text,
 add column is_required boolean not null default false,
 add column checkpoint_mode text not null default 'single' check(checkpoint_mode in ('single','in_out','multi')),
 add column venue_lat double precision check(venue_lat between -90 and 90),
 add column venue_lng double precision check(venue_lng between -180 and 180),
 add column venue_radius_m integer check(venue_radius_m between 25 and 500),
 add constraint venue_all_or_none check((venue_lat is null and venue_lng is null and venue_radius_m is null) or (venue_lat is not null and venue_lng is not null and venue_radius_m is not null));
create or replace function public.presense_eligible(p_student uuid,p_event uuid)
returns boolean language sql stable security definer set search_path=public as $$
 select public.presense_verified(p_student) and exists(
 select 1 from public.profiles p join public.school_roster r on r.student_number=p.student_id
 join public.events e on e.id=p_event
 where p.id=p_student and p.role='student' and r.active
 and (e.audience_department is null or lower(r.department)=lower(e.audience_department))
 and (e.audience_course is null or lower(r.course)=lower(e.audience_course))
 and (e.audience_year is null or r.year_level=e.audience_year)
 and (e.audience_section is null or lower(r.section)=lower(e.audience_section)));
$$;
revoke all on function public.presense_eligible(uuid,uuid) from public,anon,authenticated;
create or replace function public.presense_can_read_event(p_event uuid,p_owner uuid)
returns boolean language sql stable security definer set search_path=public as $$
 select public.is_admin() or (p_owner=auth.uid() and public.presense_verified(auth.uid()))
 or public.presense_eligible(auth.uid(),p_event)
 or exists(select 1 from public.attendance a where a.event_id=p_event and a.student_id=auth.uid());
$$;
revoke all on function public.presense_can_read_event(uuid,uuid) from public,anon;
grant execute on function public.presense_can_read_event(uuid,uuid) to authenticated;
create policy presense_event_read on public.events as restrictive for select to authenticated
 using(public.presense_can_read_event(id,created_by));
create policy presense_event_insert on public.events as restrictive for insert to authenticated
 with check(public.presense_my_verified());
create policy presense_event_update on public.events as restrictive for update to authenticated
 using(public.presense_my_verified()) with check(public.presense_my_verified());
create policy presense_event_delete on public.events as restrictive for delete to authenticated using(public.presense_my_verified());
create policy presense_staff_attendance on public.attendance as restrictive for select to authenticated
 using(student_id=auth.uid() or public.presense_my_verified());

create table public.event_checkpoints(
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.events(id) on delete cascade,
 ordinal integer not null check(ordinal>0),
 label text not null,
 opens_at timestamptz,
 closes_at timestamptz,
 unique(event_id,ordinal)
);
create table public.checkpoint_attendance(
 checkpoint_id uuid not null references public.event_checkpoints(id) on delete cascade,
 student_id uuid not null references public.profiles(id) on delete cascade,
 recorded_at timestamptz not null default clock_timestamp(),
 primary key(checkpoint_id,student_id)
);
alter table public.event_checkpoints enable row level security;
alter table public.checkpoint_attendance enable row level security;
create policy checkpoints_visible on public.event_checkpoints for select to authenticated using(exists(select 1 from public.events e where e.id=event_id));
create policy checkpoint_attendance_visible on public.checkpoint_attendance for select to authenticated using(student_id=auth.uid() or public.is_admin() or exists(select 1 from public.event_checkpoints c join public.events e on e.id=c.event_id where c.id=checkpoint_id and e.created_by=auth.uid() and public.presense_my_verified()));
grant select on public.event_checkpoints,public.checkpoint_attendance to authenticated;
revoke insert,update,delete on public.event_checkpoints,public.checkpoint_attendance from authenticated,anon;
alter table public.attendance add column completed_at timestamptz;
update public.attendance set completed_at=scanned_at where status in ('present','late');
alter table public.event_qr_tokens add column checkpoint_id uuid references public.event_checkpoints(id) on delete cascade;

create or replace function public.presense_sync_checkpoints()
returns trigger language plpgsql security definer set search_path=public as $$
declare span interval; midtime timestamptz; lasttime timestamptz;
begin
 if TG_OP='UPDATE' then
   if new.checkpoint_mode=old.checkpoint_mode and new.start_time is not distinct from old.start_time and new.end_time is not distinct from old.end_time then return new; end if;
   if exists(select 1 from public.attendance a where a.event_id=new.id) then raise exception 'Attendance checkpoints cannot change after check-ins have started.'; end if;
 end if;
 delete from public.event_checkpoints where event_id=new.id;
 if new.checkpoint_mode='single' then
   insert into public.event_checkpoints(event_id,ordinal,label,opens_at,closes_at) values(new.id,1,'Check-in',new.start_time,new.end_time);
 else
   if new.start_time is null or new.end_time is null or new.end_time-new.start_time<interval '30 minutes' then raise exception 'Checkpoint events require at least 30 minutes.'; end if;
   span:=new.end_time-new.start_time; midtime:=new.start_time+span/2; lasttime:=new.start_time+span*0.75;
   insert into public.event_checkpoints(event_id,ordinal,label,opens_at,closes_at) values(new.id,1,'Time-in',new.start_time,case when new.checkpoint_mode='in_out' then lasttime else midtime end);
   if new.checkpoint_mode='multi' then insert into public.event_checkpoints(event_id,ordinal,label,opens_at,closes_at) values(new.id,2,'Mid-event checkpoint',midtime,lasttime); end if;
   insert into public.event_checkpoints(event_id,ordinal,label,opens_at,closes_at) values(new.id,case when new.checkpoint_mode='multi' then 3 else 2 end,'Time-out',lasttime,new.end_time);
 end if;
 return new;
end;$$;
insert into public.event_checkpoints(event_id,ordinal,label,opens_at,closes_at) select id,1,'Check-in',start_time,end_time from public.events;
insert into public.checkpoint_attendance(checkpoint_id,student_id,recorded_at) select c.id,a.student_id,a.scanned_at from public.attendance a join public.event_checkpoints c on c.event_id=a.event_id where a.status in ('present','late');
create or replace function public.presense_lock_requirements()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if exists(select 1 from public.attendance a where a.event_id=old.id) and (
   new.audience_department is distinct from old.audience_department or new.audience_course is distinct from old.audience_course or
   new.audience_year is distinct from old.audience_year or new.audience_section is distinct from old.audience_section or
   new.venue_lat is distinct from old.venue_lat or new.venue_lng is distinct from old.venue_lng or new.venue_radius_m is distinct from old.venue_radius_m
 ) then raise exception 'Attendance eligibility and proximity settings cannot change after check-ins begin.'; end if;
 return new;
end;$$;
create trigger presense_lock_requirements before update on public.events for each row execute function public.presense_lock_requirements();
create trigger presense_sync_checkpoints after insert or update of checkpoint_mode,start_time,end_time on public.events for each row execute function public.presense_sync_checkpoints();

-- Device credential is a random app-install secret, not hardware attestation.
create table public.presense_devices(
 student_id uuid primary key references public.profiles(id) on delete cascade,
 token_hash text not null unique,
 enrolled_at timestamptz not null default now()
);
alter table public.presense_devices enable row level security;
revoke all on public.presense_devices from authenticated,anon;
create table public.presense_scan_attempts(
 id bigint generated always as identity primary key,
 student_id uuid references public.profiles(id) on delete cascade,
 event_id uuid references public.events(id) on delete set null,
 outcome text not null,
 attempted_at timestamptz not null default clock_timestamp()
);
create index presense_attempts_user_time on public.presense_scan_attempts(student_id,attempted_at desc);
alter table public.presense_scan_attempts enable row level security;
revoke all on public.presense_scan_attempts from authenticated,anon;
create or replace function public.presense_reset_device(p_id uuid)
returns void language plpgsql security definer set search_path=public as $$
begin
 if not public.is_admin() then raise exception 'Not authorized.'; end if;
 delete from public.presense_devices where student_id=p_id;
 insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'device_reset','profile',p_id::text,'{}'::jsonb);
end;$$;
revoke all on function public.presense_reset_device(uuid) from public,anon;
grant execute on function public.presense_reset_device(uuid) to authenticated;

-- Disable old QR entry points to avoid bypassing verification.
revoke execute on function public.issue_event_qr(uuid) from public,authenticated,anon;
revoke execute on function public.verify_qr_check_in(text,text) from public,authenticated,anon;
create or replace function public.issue_presense_qr(p_event_id uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare ev public.events%rowtype; cp public.event_checkpoints%rowtype; t text; ts timestamptz:=clock_timestamp();
begin
 select * into ev from public.events where id=p_event_id;
 if not found or not public.presense_verified(auth.uid()) or not (public.is_admin() or (ev.created_by=auth.uid() and exists(select 1 from public.profiles where id=auth.uid() and role='teacher'))) then raise exception 'Not authorized.'; end if;
 if ev.status<>'open' then raise exception 'Event is closed.'; end if;
 select * into cp from public.event_checkpoints where event_id=ev.id and (opens_at is null or opens_at<=ts) and (closes_at is null or ts<closes_at) order by ordinal desc limit 1;
 if not found then raise exception 'No attendance checkpoint is currently open.'; end if;
 t:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 delete from public.event_qr_tokens where event_id=ev.id and expires_at<ts;
 insert into public.event_qr_tokens(event_id,checkpoint_id,token_hash,issued_at,expires_at) values(ev.id,cp.id,encode(sha256(convert_to(t,'UTF8')),'hex'),ts,least(ts+interval '40 seconds',coalesce(cp.closes_at,ts+interval '40 seconds')));
 return jsonb_build_object('event',ev.event_code,'token',t,'server_now',ts,'expires_at',least(ts+interval '40 seconds',coalesce(cp.closes_at,ts+interval '40 seconds')),'checkpoint',cp.label);
end;$$;

create or replace function public.verify_presense_check_in(p_event_code text,p_token text,p_device text,p_lat double precision default null,p_lng double precision default null,p_accuracy double precision default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare actor uuid:=auth.uid(); ev public.events%rowtype; cp public.event_checkpoints%rowtype; a public.attendance%rowtype;
 ts timestamptz:=clock_timestamp(); hashed text; existing_hash text; student_no text; previous boolean:=false; required_count int; scanned_count int; distance_m double precision;
begin
 if actor is null then raise exception 'Sign in to check in.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(actor::text,0));
 if (select count(*) from public.presense_scan_attempts where student_id=actor and attempted_at>ts-interval '1 minute')>=12 then
   return jsonb_build_object('outcome','rejected','message','Too many attempts. Please wait one minute.');
 end if;
 select * into ev from public.events where event_code=p_event_code;
 begin
   if not found or ev.id is null then raise exception 'Event not found.'; end if;
   if not public.presense_eligible(actor,ev.id) then raise exception 'Your account is not verified or eligible for this event.'; end if;
   if ev.status<>'open' then raise exception 'This event is closed.'; end if;
   if p_token is null or p_token !~ '^[a-f0-9]{64}$' then raise exception 'Invalid QR code.'; end if;
   select c.* into cp from public.event_qr_tokens q join public.event_checkpoints c on c.id=q.checkpoint_id where q.event_id=ev.id and q.token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex') and q.expires_at>=ts and q.issued_at<=ts and (c.opens_at is null or c.opens_at<=ts) and (c.closes_at is null or ts<c.closes_at);
   if not found then raise exception 'QR expired or invalid. Scan the latest code.'; end if;
   if p_device is null or p_device !~ '^[a-fA-F0-9-]{36,80}$' then raise exception 'This device could not be verified.'; end if;
   if ev.venue_radius_m is not null then
     if p_lat is null or p_lng is null or p_accuracy is null or not(p_lat between -90 and 90 and p_lng between -180 and 180 and p_accuracy between 0 and least(75,ev.venue_radius_m)) then raise exception 'Accurate venue location is required. Ask the organizer for help if unavailable.'; end if;
     distance_m:=6371000*2*asin(sqrt(least(1.0,power(sin(radians(p_lat-ev.venue_lat)/2),2)+cos(radians(ev.venue_lat))*cos(radians(p_lat))*power(sin(radians(p_lng-ev.venue_lng)/2),2))));
     if distance_m>ev.venue_radius_m then raise exception 'You appear to be outside the venue. Ask the organizer for assistance.'; end if;
   end if;
   hashed:=encode(sha256(convert_to(p_device,'UTF8')),'hex');
   select token_hash into existing_hash from public.presense_devices where student_id=actor;
   if existing_hash is not null and existing_hash<>hashed then raise exception 'Device mismatch. Ask an administrator to reset your registered device.'; end if;
   if existing_hash is null then
     insert into public.presense_devices(student_id,token_hash) values(actor,hashed);
   end if;
   select student_id into student_no from public.profiles where id=actor;
   select exists(select 1 from public.checkpoint_attendance where checkpoint_id=cp.id and student_id=actor) into previous;
   if cp.ordinal>1 and exists(select 1 from public.event_checkpoints prior where prior.event_id=ev.id and prior.ordinal<cp.ordinal and not exists(select 1 from public.checkpoint_attendance ca where ca.checkpoint_id=prior.id and ca.student_id=actor)) then
     raise exception 'A previous checkpoint is missing. Ask the organizer to review your attendance.';
   end if;
   if not previous then
     insert into public.checkpoint_attendance(checkpoint_id,student_id,recorded_at) values(cp.id,actor,ts);
   end if;
   if not previous then
     insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(actor,'checkpoint_recorded','event',ev.id::text,jsonb_build_object('checkpoint',cp.label,'via','qr'));
   end if;
   select * into a from public.attendance where student_id=actor and event_id=ev.id;
   if not found then
     insert into public.attendance(student_id,event_id,scanned_at,recorded_by,recorded_via) values(actor,ev.id,ts,actor,'qr') returning * into a;
   end if;
   select count(*) into required_count from public.event_checkpoints where event_id=ev.id;
   select count(*) into scanned_count from public.checkpoint_attendance ca join public.event_checkpoints c on c.id=ca.checkpoint_id where c.event_id=ev.id and ca.student_id=actor;
   if scanned_count=required_count and a.completed_at is null then update public.attendance set completed_at=ts where id=a.id returning * into a; end if;
   insert into public.presense_scan_attempts(student_id,event_id,outcome) values(actor,ev.id,case when previous then 'duplicate' else 'recorded' end);
   return jsonb_build_object('outcome',case when previous then 'already_checked_in' else 'recorded' end,'event_title',ev.title,'event_code',ev.event_code,'status',a.status,'scanned_at',case when previous then (select recorded_at from public.checkpoint_attendance where checkpoint_id=cp.id and student_id=actor) else ts end,'late_after_minutes',ev.late_after_minutes,'school_student_id',student_no,'checkpoint',cp.label,'completed',scanned_count,'required',required_count);
 exception when unique_violation then
   insert into public.presense_scan_attempts(student_id,event_id,outcome) values(actor,ev.id,'device_conflict');
   return jsonb_build_object('outcome','rejected','message','This device is already registered to another account. Ask an administrator for help.');
 when others then
   insert into public.presense_scan_attempts(student_id,event_id,outcome) values(actor,ev.id,'rejected');
   return jsonb_build_object('outcome','rejected','message',case when SQLSTATE='P0001' then SQLERRM else 'Attendance could not be verified. Try again or ask the organizer.' end);
 end;
end;$$;
revoke all on function public.issue_presense_qr(uuid),public.verify_presense_check_in(text,text,text,double precision,double precision,double precision) from public,anon;
grant execute on function public.issue_presense_qr(uuid),public.verify_presense_check_in(text,text,text,double precision,double precision,double precision) to authenticated;
-- Manual check-ins/corrections retain the original audited flow. A manual record satisfies the first checkpoint only.
create or replace function public.presense_guard_attendance_insert()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is not null then
   if not public.presense_verified(auth.uid()) or not public.presense_eligible(new.student_id,new.event_id) then raise exception 'Account verification and event eligibility are required.'; end if;
 end if;
 return new;
end;$$;
create trigger presense_attendance_guard before insert on public.attendance for each row execute function public.presense_guard_attendance_insert();
create or replace function public.presense_manual_progress()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.recorded_via in ('manual','correction') and new.status in ('present','late') then
   insert into public.checkpoint_attendance(checkpoint_id,student_id,recorded_at) select id,new.student_id,new.scanned_at from public.event_checkpoints where event_id=new.event_id and ordinal=1 on conflict do nothing;
   if (select count(*) from public.event_checkpoints where event_id=new.event_id)=1 then
     update public.attendance set completed_at=new.scanned_at where id=new.id;
   end if;
 end if;
 return new;
end;$$;
create trigger presense_manual_progress after insert on public.attendance for each row execute function public.presense_manual_progress();
create or replace function public.presense_cleanup_progress()
returns trigger language plpgsql security definer set search_path=public as $$
begin
 delete from public.checkpoint_attendance ca using public.event_checkpoints c where ca.checkpoint_id=c.id and c.event_id=old.event_id and ca.student_id=old.student_id;
 return old;
end;$$;
create trigger presense_cleanup_progress after delete on public.attendance for each row execute function public.presense_cleanup_progress();

create policy presense_profile_reads on public.profiles as restrictive for select to authenticated
 using(id=auth.uid() or public.presense_my_verified());
create policy presense_request_reads on public.attendance_correction_requests as restrictive for select to authenticated
 using(student_id=auth.uid() or public.presense_my_verified());
create or replace function public.search_checkin_students(p_event_id uuid,p_query text)
returns table(id uuid, full_name text, student_id text, email text)
language plpgsql security definer set search_path=public
as $student_search$
declare actor uuid := auth.uid(); ev public.events%rowtype;
begin
  if not public.presense_verified(actor) then raise exception 'Account verification is required.'; end if;
  select * into ev from public.events where events.id=p_event_id;
  if not found then raise exception 'Event not found.'; end if;
  if not (public.is_admin() or (ev.created_by=actor and exists(
      select 1 from public.profiles where profiles.id=actor and role='teacher'))) then
    raise exception 'Not authorized to search students.';
  end if;
  if length(trim(coalesce(p_query,'')))<2 then
    raise exception 'Enter at least two characters.';
  end if;
  return query
  select p.id,p.full_name,p.student_id,p.email
  from public.profiles p where p.role='student' and public.presense_eligible(p.id,p_event_id) and
    (p.student_id ilike '%'||trim(p_query)||'%' or
     p.full_name ilike '%'||trim(p_query)||'%' or
     p.email ilike '%'||trim(p_query)||'%')
  order by p.full_name limit 15;
end;
$student_search$;
create or replace function public.mark_attendance_request_reviewing(p_request_id uuid)
returns void language plpgsql security definer set search_path=public
as $mark_review$
declare actor uuid:=auth.uid(); event_owner uuid;
begin
 if not public.presense_verified(actor) then raise exception 'Account verification is required.'; end if;
 select e.created_by into event_owner
 from public.attendance_correction_requests r
 join public.events e on e.id=r.event_id where r.id=p_request_id;
 if not found then raise exception 'Request not found.'; end if;
 if not (public.is_admin() or (event_owner=actor and exists(
   select 1 from public.profiles where id=actor and role='teacher'))) then
   raise exception 'Not authorized.';
 end if;
 update public.attendance_correction_requests set status='under_review'
 where id=p_request_id and status='pending';
 if found then
   insert into public.audit_logs(actor_id,action,entity_type,entity_id,details)
   values(actor,'correction_review_started','attendance_request',p_request_id::text,'{}'::jsonb);
 end if;
end;
$mark_review$;
create or replace function public.submit_attendance_request(
  p_event_id uuid,p_issue_type text,p_requested_status text,p_reason text)
returns uuid language plpgsql security definer set search_path=public
as $submit_request$
declare actor uuid:=auth.uid(); attendance_ref uuid; request_id uuid;
begin
 if not public.presense_verified(actor) or not public.presense_eligible(actor,p_event_id) then raise exception 'Verified eligible students only.'; end if;
 if not exists(select 1 from public.profiles where id=actor and role='student') then
   raise exception 'Only Students can request corrections.';
 end if;
 if not exists(select 1 from public.events where id=p_event_id) then
   raise exception 'Event not found.';
 end if;
 if p_issue_type not in ('incorrect_status','missing','wrong_event','other')
   or p_requested_status not in ('present','late','excused')
   or length(trim(coalesce(p_reason,''))) not between 10 and 1000 then
   raise exception 'Choose a valid issue, status and explanation (10–1000 characters).';
 end if;
 select id into attendance_ref from public.attendance
 where student_id=actor and event_id=p_event_id;
 if p_issue_type='missing' and attendance_ref is not null then
   raise exception 'You already have attendance for this event.';
 end if;
 if p_issue_type='incorrect_status' and attendance_ref is null then
   raise exception 'Choose Missing Attendance if no record exists.';
 end if;
 insert into public.attendance_correction_requests(
   student_id,event_id,attendance_id,issue_type,requested_status,reason)
 values(actor,p_event_id,attendance_ref,p_issue_type,p_requested_status,trim(p_reason))
 returning id into request_id;
 insert into public.audit_logs(actor_id,action,entity_type,entity_id,details)
 values(actor,'correction_requested','attendance_request',request_id::text,
   jsonb_build_object('event_id',p_event_id,'issue_type',p_issue_type));
 return request_id;
exception when unique_violation then raise exception 'You already have a pending request for this event.';
end;
$submit_request$;


-- Staff-assisted check-in can record the currently open checkpoint after in-person identity review.
create or replace function public.manual_check_in(p_event_id uuid,p_student_id uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path=public as $$
declare actor uuid:=auth.uid(); ev public.events%rowtype; cp public.event_checkpoints%rowtype; a public.attendance%rowtype; ts timestamptz:=clock_timestamp(); n int; required_count int;
begin
 if not public.presense_verified(actor) then raise exception 'Verified staff only.'; end if;
 if length(trim(coalesce(p_reason,''))) not between 5 and 500 then raise exception 'Enter a reason of 5–500 characters.'; end if;
 select * into ev from public.events where id=p_event_id;
 if not found or not(public.is_admin() or (ev.created_by=actor and exists(select 1 from public.profiles where id=actor and role='teacher'))) then raise exception 'Not authorized.'; end if;
 if not public.presense_eligible(p_student_id,ev.id) then raise exception 'Student is not verified or eligible.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_student_id::text,0));
 select * into cp from public.event_checkpoints where event_id=ev.id and (opens_at is null or opens_at<=ts) and (closes_at is null or ts<closes_at) order by ordinal desc limit 1;
 if ev.status<>'open' or cp.id is null then
   if not public.is_admin() then raise exception 'No attendance checkpoint is currently open.'; end if;
   select * into cp from public.event_checkpoints where event_id=ev.id and ordinal=1;
 end if;
 if cp.id is null then raise exception 'No attendance checkpoint found.'; end if;
 if exists(select 1 from public.checkpoint_attendance where checkpoint_id=cp.id and student_id=p_student_id) then raise exception 'This checkpoint is already recorded.'; end if;
 if cp.ordinal>1 and exists(select 1 from public.event_checkpoints prior where prior.event_id=ev.id and prior.ordinal<cp.ordinal and not exists(select 1 from public.checkpoint_attendance ca where ca.checkpoint_id=prior.id and ca.student_id=p_student_id)) then raise exception 'Previous checkpoint is missing. Review the record first.'; end if;
 select * into a from public.attendance where student_id=p_student_id and event_id=ev.id;
 if not found then insert into public.attendance(student_id,event_id,scanned_at,recorded_by,recorded_via,checkin_note) values(p_student_id,ev.id,ts,actor,'manual',trim(p_reason)) returning * into a; end if;
 insert into public.checkpoint_attendance(checkpoint_id,student_id,recorded_at) values(cp.id,p_student_id,ts) on conflict do nothing;
 select count(*) into n from public.checkpoint_attendance ca join public.event_checkpoints c on c.id=ca.checkpoint_id where c.event_id=ev.id and ca.student_id=p_student_id;
 select count(*) into required_count from public.event_checkpoints where event_id=ev.id;
 if n=required_count and a.completed_at is null then update public.attendance set completed_at=ts where id=a.id; end if;
 insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(actor,'manual_checkpoint','event',ev.id::text,jsonb_build_object('checkpoint',cp.label,'student_id',p_student_id,'reason',trim(p_reason)));
 return jsonb_build_object('status',a.status,'scanned_at',ts,'checkpoint',cp.label,'completed',n,'required',required_count);
end;$$;

-- Deterministic review flags are not fraud determinations, and are never sent to Gemini with identifiers.
create table public.presense_integrity_reviews(
 event_id uuid not null references public.events(id) on delete cascade,
 student_id uuid not null references public.profiles(id) on delete cascade,
 flag_type text not null,
 note text not null,
 reviewed_by uuid references public.profiles(id),
 reviewed_at timestamptz not null default now(),
 primary key(event_id,student_id,flag_type)
);
alter table public.presense_integrity_reviews enable row level security;
revoke all on public.presense_integrity_reviews from anon,authenticated;
create or replace function public.presense_integrity_flags(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare ev public.events%rowtype;
begin
 select * into ev from public.events where id=p_event;
 if not found or not public.presense_verified(auth.uid()) or not(public.is_admin() or (ev.created_by=auth.uid() and exists(select 1 from public.profiles where id=auth.uid() and role='teacher'))) then raise exception 'Not authorized.'; end if;
 return coalesce((with flags as (
   select student_id,'repeated_rejections'::text as flag_type,count(*)::int as occurrences from public.presense_scan_attempts where event_id=p_event and outcome='rejected' group by student_id having count(*)>=3
   union all select student_id,'device_conflict',count(*)::int from public.presense_scan_attempts where event_id=p_event and outcome='device_conflict' group by student_id
   union all select a.student_id,'close_venue_checkins',count(*)::int from public.attendance a join public.attendance b on b.student_id=a.student_id and b.event_id<>a.event_id and abs(extract(epoch from (a.scanned_at-b.scanned_at)))<300 join public.events other on other.id=b.event_id where a.event_id=p_event and a.recorded_via='qr' and b.recorded_via='qr' and ev.venue is not null and other.venue is not null and lower(ev.venue)<>lower(other.venue) group by a.student_id
 ) select jsonb_agg(jsonb_build_object('student_id',f.student_id,'student_number',p.student_id,'name',p.full_name,'type',f.flag_type,'occurrences',f.occurrences,'reviewed',r.reviewed_at is not null,'note',r.note)) from flags f join public.profiles p on p.id=f.student_id left join public.presense_integrity_reviews r on r.event_id=p_event and r.student_id=f.student_id and r.flag_type=f.flag_type),'[]'::jsonb);
end;$$;
create or replace function public.presense_review_flag(p_event uuid,p_student uuid,p_flag text,p_note text)
returns void language plpgsql security definer set search_path=public as $$
declare flags jsonb;
begin
 if not public.is_admin() or length(trim(coalesce(p_note,''))) not between 5 and 500 then raise exception 'Admin review and a note are required.'; end if;
 flags:=public.presense_integrity_flags(p_event);
 if not exists(select 1 from jsonb_array_elements(flags) f where f->>'student_id'=p_student::text and f->>'type'=p_flag) then raise exception 'Flag no longer available.'; end if;
 insert into public.presense_integrity_reviews(event_id,student_id,flag_type,note,reviewed_by) values(p_event,p_student,p_flag,trim(p_note),auth.uid()) on conflict(event_id,student_id,flag_type) do update set note=excluded.note,reviewed_by=excluded.reviewed_by,reviewed_at=now();
 insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'integrity_review','event',p_event::text,jsonb_build_object('student_id',p_student,'flag',p_flag,'note',trim(p_note)));
end;$$;
revoke all on function public.presense_integrity_flags(uuid),public.presense_review_flag(uuid,uuid,text,text) from public,anon;
grant execute on function public.presense_integrity_flags(uuid),public.presense_review_flag(uuid,uuid,text,text) to authenticated;

-- Read-only aggregate analytics. No student names, email, device identifiers or precise locations returned.
create or replace function public.presense_event_metrics(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path=public as $$
declare e public.events%rowtype; expected integer; recorded integer; late integer; completed integer; manual_count integer; excused_count integer; rejected integer; conflicts integer;
begin
 select * into e from public.events where id=p_event;
 if not found or not public.presense_verified(auth.uid()) or not (public.is_admin() or (e.created_by=auth.uid() and exists(select 1 from public.profiles where id=auth.uid() and role='teacher'))) then raise exception 'Not authorized.'; end if;
 select count(*) into expected from public.school_roster r where r.active and (e.audience_department is null or lower(r.department)=lower(e.audience_department)) and (e.audience_course is null or lower(r.course)=lower(e.audience_course)) and (e.audience_year is null or r.year_level=e.audience_year) and (e.audience_section is null or lower(r.section)=lower(e.audience_section));
 select count(*) filter(where status in ('present','late')),count(*) filter(where status='late'),count(*) filter(where completed_at is not null and status in ('present','late')),count(*) filter(where recorded_via='manual'),count(*) filter(where status='excused') into recorded,late,completed,manual_count,excused_count from public.attendance where event_id=e.id;
 select count(*) filter(where outcome='rejected'),count(*) filter(where outcome='device_conflict') into rejected,conflicts from public.presense_scan_attempts where event_id=e.id;
 return jsonb_build_object('event',e.title,'expected',expected,'recorded',recorded,'late',late,'completed',completed,'manual',manual_count,'excused',excused_count,'rejected_attempts',rejected,'device_conflicts',conflicts,'integrity_flag_count',jsonb_array_length(public.presense_integrity_flags(p_event)),'ended',e.status='closed' or coalesce(e.end_time<now(),false));
end;$$;
revoke all on function public.presense_event_metrics(uuid) from public,anon;
grant execute on function public.presense_event_metrics(uuid) to authenticated;
create table public.presense_ai_usage(
 actor_id uuid not null references public.profiles(id) on delete cascade,
 operation text not null, created_at timestamptz not null default clock_timestamp()
);
create index presense_ai_usage_actor_time on public.presense_ai_usage(actor_id,created_at);
alter table public.presense_ai_usage enable row level security;
revoke all on public.presense_ai_usage from authenticated,anon;
create or replace function public.presense_ai_allow(p_operation text)
returns boolean language plpgsql security definer set search_path=public as $$
begin
 if not public.presense_verified(auth.uid()) or p_operation not in ('draft','analysis','integrity','question','recap','correction','recommendations') then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text,1));
 if (select count(*) from public.presense_ai_usage where actor_id=auth.uid() and created_at>now()-interval '1 hour')>=30 then return false; end if;
 insert into public.presense_ai_usage(actor_id,operation) values(auth.uid(),p_operation);
 return true;
end;$$;
revoke all on function public.presense_ai_allow(text) from public,anon;
grant execute on function public.presense_ai_allow(text) to authenticated;

-- Participation credentials are issued only after complete attendance. Public lookups disclose no student PII.
create table public.presense_certificates(
 id uuid primary key default gen_random_uuid(),
 attendance_id uuid unique not null references public.attendance(id) on delete cascade,
 issued_at timestamptz not null default now()
);
alter table public.presense_certificates enable row level security;
revoke all on public.presense_certificates from anon,authenticated;
create or replace function public.presense_issue_certificate(p_event uuid)
returns jsonb language plpgsql security definer set search_path=public as $$
declare a public.attendance%rowtype; cert public.presense_certificates%rowtype; event_title text;
begin
 select * into a from public.attendance where event_id=p_event and student_id=auth.uid() and completed_at is not null and status in ('present','late');
 if not found or not public.presense_verified(auth.uid()) then raise exception 'Complete verified attendance first.'; end if;
 insert into public.presense_certificates(attendance_id) values(a.id) on conflict(attendance_id) do nothing;
 select * into cert from public.presense_certificates where attendance_id=a.id;
 select title into event_title from public.events where id=p_event;
 return jsonb_build_object('id',cert.id,'event',event_title,'completed_at',a.completed_at,'issued_at',cert.issued_at);
end;$$;
create or replace function public.presense_verify_certificate(p_code uuid)
returns jsonb language sql stable security definer set search_path=public as $$
 select coalesce((select jsonb_build_object('valid',true,'id',cert.id,'event',e.title,'completed_at',a.completed_at,'issued_at',cert.issued_at)
 from public.presense_certificates cert join public.attendance a on a.id=cert.attendance_id join public.events e on e.id=a.event_id where cert.id=p_code and a.completed_at is not null and a.status in ('present','late')),jsonb_build_object('valid',false));
$$;
revoke all on function public.presense_issue_certificate(uuid),public.presense_verify_certificate(uuid) from public,anon;
grant execute on function public.presense_issue_certificate(uuid) to authenticated;
grant execute on function public.presense_verify_certificate(uuid) to authenticated,anon;
-- Keep attendance/audit records intact; remove operational telemetry only when an admin requests it.
create or replace function public.presense_purge_telemetry()
returns jsonb language plpgsql security definer set search_path=public as $$
declare scans int; ai int;
begin
 if not public.is_admin() then raise exception 'Only verified admins can prune telemetry.'; end if;
 delete from public.presense_scan_attempts where attempted_at<now()-interval '90 days'; get diagnostics scans=row_count;
 delete from public.presense_ai_usage where created_at<now()-interval '90 days'; get diagnostics ai=row_count;
 insert into public.audit_logs(actor_id,action,entity_type,entity_id,details) values(auth.uid(),'telemetry_cleanup','system','presense',jsonb_build_object('scan_attempts',scans,'ai_usage',ai));
 return jsonb_build_object('scans',scans,'ai',ai);
end;$$;
revoke all on function public.presense_purge_telemetry() from public,anon;
grant execute on function public.presense_purge_telemetry() to authenticated;
commit;
