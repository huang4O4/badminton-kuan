-- Booked court numbers per ก๊วน ("เลขคอร์ทที่จองได้"). Additive only; independent of 20261106000008.
-- matches.court_no stays the court slot 1..courts. sessions.court_numbers maps slot i -> the real court number
-- (court_numbers[i]). null (all existing sessions) = 1..courts. The app validates 1-999, unique, one per slot.
alter table public.sessions add column if not exists court_numbers int[];
alter table public.sessions drop constraint if exists sessions_court_numbers_check;
alter table public.sessions add constraint sessions_court_numbers_check
  check (court_numbers is null or cardinality(court_numbers) = courts);
