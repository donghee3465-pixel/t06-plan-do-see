INSERT INTO plans VALUES ('fixture','테스트 계획','2026-01-01','2026-01-10','normal','저장 확인',NULL,NULL,'2026-01-11T00:00:00Z'),('fixture-next','테스트 다음 계획','2026-01-11','2026-01-12','normal','연계 확인',NULL,NULL,'2026-01-11T00:00:00Z');
INSERT INTO tasks VALUES ('fixture-task','fixture','테스트 할 일','2026-01-10','normal','검증',5,0,NULL);
INSERT INTO runs VALUES ('fixture-run','fixture-task','2026-01-10T01:00:00Z','2026-01-10T01:10:00Z',10,'','연계 확인','');
INSERT INTO reviews VALUES ('fixture','실행 시각 기록','fixture-next','2026-01-11T00:00:00Z');
