---
layout: "paper-local"
lang: "ko"
paper: "time-indexing"
order: 3
permalink: "/ko/papers/time-indexing/"
title: "순차적 매니퓰레이션 작업을 위한 심층 강화학습에서 귀납 편향으로서의 시간 인덱싱"
breaks: "순차적 매니퓰레이션 작업을 위한 심층 강화학습에서 귀납 편향으로서의 시간 인덱싱"
description: "정해진 시간 구간마다 다른 행동 헤드를 쓰는 간단한 정책 구조입니다. 단계가 이어지는 Metaworld 매니퓰레이션 작업의 심층 강화학습에서, 출력 헤드가 하나뿐인 보통 정책보다 좋은 성능을 냈습니다. IROS 2023 워크숍 논문."
keywords:
- "시간 인덱싱"
- "귀납 편향"
- "심층 강화학습"
- "멀티헤드 정책"
- "순차적 매니퓰레이션"
- "스킬 학습"
- "PPO"
- "Metaworld"
- "Stable-Baselines3"
share_image: "/cubes/time-indexing-share.jpg"
last_modified_at: "2026-12-29"
alt: "해 질 녘의 정육면체 안뜰. 로봇 팔 옆의 둥근 탁자는 세 가지 색으로 나뉜 시계이기도 하다. 밝은 바늘이 시간과 지금 일하는 정책의 헤드를 가리킨다. 첫 번째 헤드는 뚜껑을 가져오고, 두 번째는 토기 냄비에 뚜껑을 덮고, 세 번째는 팔을 제자리로 돌린다"
use_title: "내 학습 코드에서 쓰기"
text: "<code>TimeIndexed</code>는 헤드가 여러 개인 평범한 PyTorch 모듈이고, 어느 헤드가 일할지는 시간이 정합니다. 학습 코드의 나머지는 그대로 두면 됩니다. <a href=\"/ko/stagepolicy/\">stagepolicy</a> 패키지에 들어 있으며, PPO와 모방학습, 작은 연습 작업 네 가지도 함께 있습니다."
code: |-
  from stagepolicy import TimeIndexed

  policy = TimeIndexed(39, 4, heads=3)
  # t: 에피소드가 얼마나 지났는지 (0에서 1)
  action = policy(obs, t)[:, 0]

  # Stable-Baselines3에서 쓸 때
  from stagepolicy import sb3
  PPO(sb3.TimeIndexedPolicy, sb3.WithTime(env))
tested: "단계가 있는 작은 작업 세 가지를 세 번씩, 백만 스텝 동안 시행착오로 학습시켰습니다. 보통 네트워크는 아홉 번 모두 실패했고, 시간을 알려 주어도 마찬가지였습니다. <code>TimeIndexed</code>는 네 번 성공했습니다. 냄비 뚜껑 덮기는 세 번 모두, 고리를 기둥에 끼우기는 한 번입니다. 좋은 시연 데이터가 백 개 있으면 보통 네트워크도 세 작업 중 두 가지를 배웁니다."
ask: "https://qureshinomaan.github.io/ko/stagepolicy/guide.txt 를 읽고 stagepolicy를 설치한 다음, 제 학습 스크립트에 TimeIndexed를 넣어 주세요. 나머지는 그대로 두고 두 결과를 비교해 주세요."
film: "영상의 정책은 이 패키지로 시행착오를 거쳐 작업을 배웠습니다. 옅은 선은 다른 두 헤드라면 어디로 갔을지를 보여 줍니다. 방은 Stephane Agullo의 <a href=\"https://superspl.at/view?id=cdcec084\">가우시안 스플랫 아파트</a>(<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>)에서 가져왔습니다. 로봇 모델은 MuJoCo Menagerie의 것입니다."
faq:
- q: "단계가 여러 개인 매니퓰레이션 작업에서 PPO가 왜 중간에 막히나요?"
  a: "네트워크 하나가 전혀 다른 일들을 차례로 해야 하고, 언제 바꿀지도 스스로 알아내야 하기 때문입니다. 논문은 정책에 헤드를 여러 개 두고 어느 것이 일할지 시간이 정하게 합니다. 파이썬에서는 stagepolicy의 TimeIndexed를 쓰면 됩니다. 평범한 PyTorch 모듈이며 Stable-Baselines3에서도 됩니다."
- q: "시간 인덱싱이란 무엇인가요?"
  a: "정책에 행동 헤드를 여러 개 두고 각각을 정해진 시간만큼 차례로 쓰는 것입니다. 작업 전체를 출력 헤드 하나로 처리하는 대신, 헤드마다 다가가기나 잡기 같은 기본 동작 하나만 배우면 됩니다."
- q: "헤드는 몇 개로 하면 되나요?"
  a: "작업의 단계 수와 비슷하게 하면 되고, 3개로 시작하는 것이 좋습니다. 에피소드는 헤드마다 똑같이 나뉘므로, 에피소드 길이를 작업에 걸리는 시간과 비슷하게 맞추세요."
---
