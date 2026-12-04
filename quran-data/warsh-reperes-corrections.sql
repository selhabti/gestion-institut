-- Corrections proposées pour les repères Warsh interpolés (e2e d'abord, jamais en prod sans accord).
begin;
update public.reperes set sourate = 16, verset = 38, page = 271, exact = true where riwaya = 'warsh' and sens = 'fatiha_vers_nas' and huitieme = 215;
update public.reperes set sourate = 50, verset = 27, page = 519, exact = true where riwaya = 'warsh' and sens = 'fatiha_vers_nas' and huitieme = 414;
update public.reperes set sourate = 51, verset = 1, page = 520, exact = true where riwaya = 'warsh' and sens = 'fatiha_vers_nas' and huitieme = 415;
update public.reperes set sourate = 60, verset = 7, page = 550, exact = true where riwaya = 'warsh' and sens = 'fatiha_vers_nas' and huitieme = 438;
update public.reperes set sourate = 61, verset = 1, page = 551, exact = true where riwaya = 'warsh' and sens = 'fatiha_vers_nas' and huitieme = 439;
update public.reperes set sourate = 84, verset = 1, page = 589, exact = true where riwaya = 'warsh' and sens = 'fatiha_vers_nas' and huitieme = 469;
update public.reperes set sourate = 84, verset = 16, page = 589, exact = true where riwaya = 'warsh' and sens = 'fatiha_vers_nas' and huitieme = 470;
update public.reperes set sourate = 85, verset = 12, page = 590, exact = true where riwaya = 'warsh' and sens = 'fatiha_vers_nas' and huitieme = 471;
update public.reperes set sourate = 92, verset = 1, page = 595, exact = true where riwaya = 'warsh' and sens = 'fatiha_vers_nas' and huitieme = 475;
update public.reperes set sourate = 93, verset = 1, page = 596, exact = true where riwaya = 'warsh' and sens = 'fatiha_vers_nas' and huitieme = 476;
update public.reperes set sourate = 94, verset = 1, page = 596, exact = true where riwaya = 'warsh' and sens = 'fatiha_vers_nas' and huitieme = 477;
update public.reperes set sourate = 100, verset = 1, page = 599, exact = true where riwaya = 'warsh' and sens = 'fatiha_vers_nas' and huitieme = 478;
update public.reperes set sourate = 100, verset = 9, page = 600, exact = true where riwaya = 'warsh' and sens = 'fatiha_vers_nas' and huitieme = 479;
commit;
