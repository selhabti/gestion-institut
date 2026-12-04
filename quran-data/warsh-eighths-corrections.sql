-- Corrections proposées pour les débuts de huitième Warsh (e2e d'abord, jamais en prod sans accord).
-- Ne corrige que les bornes échantillonnées par warsh-validation.json.
begin;
update public.quran_warsh_eighths set start_id = 1907, start_surah = 16, start_ayah = 1, start_page = 267, juz = 14 where number = 213;
update public.quran_warsh_eighths set start_id = 1921, start_surah = 16, start_ayah = 15, start_page = 269, juz = 14 where number = 214;
update public.quran_warsh_eighths set start_id = 1936, start_surah = 16, start_ayah = 30, start_page = 270, juz = 14 where number = 215;
update public.quran_warsh_eighths set start_id = 1944, start_surah = 16, start_ayah = 38, start_page = 271, juz = 14 where number = 216;
update public.quran_warsh_eighths set start_id = 4611, start_surah = 50, start_ayah = 1, start_page = 518, juz = 26 where number = 413;
update public.quran_warsh_eighths set start_id = 4619, start_surah = 50, start_ayah = 9, start_page = 518, juz = 26 where number = 414;
update public.quran_warsh_eighths set start_id = 4637, start_surah = 50, start_ayah = 27, start_page = 519, juz = 26 where number = 415;
update public.quran_warsh_eighths set start_id = 4656, start_surah = 51, start_ayah = 1, start_page = 520, juz = 26 where number = 416;
update public.quran_warsh_eighths set start_id = 5128, start_surah = 60, start_ayah = 1, start_page = 549, juz = 28 where number = 438;
update public.quran_warsh_eighths set start_id = 5134, start_surah = 60, start_ayah = 7, start_page = 550, juz = 28 where number = 439;
update public.quran_warsh_eighths set start_id = 5141, start_surah = 61, start_ayah = 1, start_page = 551, juz = 28 where number = 440;
update public.quran_warsh_eighths set start_id = 5776, start_surah = 81, start_ayah = 1, start_page = 586, juz = 30 where number = 467;
update public.quran_warsh_eighths set start_id = 5805, start_surah = 82, start_ayah = 1, start_page = 587, juz = 30 where number = 468;
update public.quran_warsh_eighths set start_id = 5837, start_surah = 83, start_ayah = 14, start_page = 588, juz = 30 where number = 469;
update public.quran_warsh_eighths set start_id = 5860, start_surah = 84, start_ayah = 1, start_page = 589, juz = 30 where number = 470;
update public.quran_warsh_eighths set start_id = 5875, start_surah = 84, start_ayah = 16, start_page = 589, juz = 30 where number = 471;
update public.quran_warsh_eighths set start_id = 5896, start_surah = 85, start_ayah = 12, start_page = 590, juz = 30 where number = 472;
update public.quran_warsh_eighths set start_id = 6021, start_surah = 91, start_ayah = 1, start_page = 595, juz = 30 where number = 475;
update public.quran_warsh_eighths set start_id = 6036, start_surah = 92, start_ayah = 1, start_page = 595, juz = 30 where number = 476;
update public.quran_warsh_eighths set start_id = 6057, start_surah = 93, start_ayah = 1, start_page = 596, juz = 30 where number = 477;
update public.quran_warsh_eighths set start_id = 6068, start_surah = 94, start_ayah = 1, start_page = 596, juz = 30 where number = 478;
update public.quran_warsh_eighths set start_id = 6126, start_surah = 100, start_ayah = 1, start_page = 599, juz = 30 where number = 479;
update public.quran_warsh_eighths set start_id = 6134, start_surah = 100, start_ayah = 9, start_page = 600, juz = 30 where number = 480;
commit;
