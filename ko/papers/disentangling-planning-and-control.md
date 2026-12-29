---
layout: "paper-local"
lang: "ko"
paper: "disentangling-planning-and-control"
order: 4
permalink: "/ko/papers/disentangling-planning-and-control/"
title: "탁상 비파지 매니퓰레이션: 계획과 제어의 분리"
breaks: "탁상 비파지 매니퓰레이션: 계획과 제어의 분리"
description: "물건을 잡지 않고 쳐서 미끄러뜨려 탁자 위 목표까지 보냅니다. 장면 전체를 보는 A* 플래너가 장애물을 피하는 길을 찾고, 물건만 보는 강화학습 제어기가 한 번 한 번의 타격을 맡습니다. 장면이 바뀌어도 새 제어기가 필요 없습니다. IEEE CASE 2023."
keywords:
- "비파지 조작"
- "밀기"
- "타격으로 밀기"
- "탁상 매니퓰레이션"
- "A* 계획"
- "강화학습"
- "로봇 팔"
share_image: "/cubes/disentangling-share.jpg"
last_modified_at: "2026-12-29"
alt: "해 질 녘의 정육면체 테라스에서 로봇 팔이 둥근 탁자 한가운데 서 있다. 색이 있는 빛은 자리마다 화분을 어느 쪽으로 피해 가야 하는지 나타낸다. 팔이 흰 원반을 치면 원반이 금색 고리에서 다음 고리로 미끄러진다"
use_title: "내 로봇에서 쓰기"
text: "<code>Push</code>는 로봇에게 어디를, 어느 방향으로, 얼마나 빠르게 칠지 알려 줍니다. 플래너는 장면 전체를 보고 장애물을 피하는 길을 찾습니다. 제어기는 물건만 보고, 칠 때마다 얼마나 미끄러지는지 배웁니다. <a href=\"/ko/tablework/\">tablework</a> 패키지에 들어 있습니다."
code: |-
  from tablework import Push

  # 단위는 미터: 목표의 x, y와
  # 장애물마다 x, y, 반지름
  push = Push(goal=(0.60, 0.30),
              obstacles=[(0.50, 0.00, 0.05)])

  while (s := push(where_is_it())):
      strike(s.start, s.direction,
             s.speed, s.through)
tested: "곧은 길이 막힌 시뮬레이션 탁자 200개에서 매번 아무것도 건드리지 않고 목표에 도착했습니다. 보통 네 번 쳤고 오차는 5 mm였습니다. 마찰과 무게는 매번 달랐고 알려 주지도 않았습니다. 친 결과에서 배우지 않으면 125번, 목표를 향해 곧장 치기만 하면 10번만 성공했습니다. 논문은 제어기를 강화학습으로 학습시켰고, 여기 있는 제어기는 숫자 두 개를 그 자리에서 배웁니다. 실제 로봇에서는 아직 시험하지 않았습니다."
ask: "https://qureshinomaan.github.io/ko/tablework/guide.txt 를 읽고 tablework를 설치한 다음, tablework demo push 를 실행해 그림을 보여 주세요. 그런 다음 Push를 제 로봇에 연결하는 함수 두 개를 써 주세요."
film: "영상은 시뮬레이션 탁자에서 <code>Push</code>가 실제로 동작한 모습입니다. 팔의 관절 각도는 영상을 위해 따로 계산했습니다. 방은 Stephane Agullo의 <a href=\"https://superspl.at/view?id=cdcec084\">가우시안 스플랫 아파트</a>(<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>)에서 가져왔습니다. 로봇 모델은 MuJoCo Menagerie의 것입니다."
faq:
- q: "로봇이 물건을 잡지 않고 장애물을 피해 밀려면 어떻게 하나요?"
  a: "문제를 둘로 나눕니다. 장면을 보는 플래너가 장애물을 피하는 길을 찾고, 물건만 보는 제어기가 한 지점에서 다음 지점으로 쳐서 보냅니다. 그래서 장면이 바뀌어도 새 제어기가 필요 없습니다. 파이썬에서는 tablework의 Push를 쓰면 되고, 물건이 얼마나 미끄러지는지 스스로 친 결과에서 배웁니다."
- q: "언제 잡지 않고 미는 것이 좋은가요?"
  a: "물건이 너무 넓거나 납작하거나 다른 물건에 가려서 그리퍼로 잡을 수 없을 때입니다."
- q: "마찰 계수나 무게를 알아야 하나요?"
  a: "아니요. 칠 때마다 물건이 멈춘 자리를 보고 스스로 고칩니다. 카메라가 3 mm 틀리고 치는 속도가 5% 어긋나도, 시뮬레이션에서 200번 중 195번 성공했습니다."
---
