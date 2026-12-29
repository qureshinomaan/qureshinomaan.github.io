---
layout: "paper-local"
lang: "ko"
paper: "deep-sequenced-linear-dynamical-systems"
order: 8
permalink: "/ko/papers/deep-sequenced-linear-dynamical-systems/"
title: "매니퓰레이션 정책 학습을 위한 심층 순차 선형 동역학 시스템"
breaks: "매니퓰레이션 정책 학습을 위한 심층 순차 선형 동역학 시스템"
description: "네트워크는 목표만 정하고, 학습된 선형 동역학 시스템들이 차례로 로봇을 그곳까지 부드럽게 끌어당깁니다. 논문은 이 미분 가능한 구조를 귀납 편향으로 삼아 로봇 매니퓰레이션 정책을 학습합니다. ICLR 2022 워크숍 논문."
keywords:
- "선형 동역학 시스템"
- "귀납 편향"
- "정책 구조"
- "강화학습"
- "모방학습"
- "로봇 매니퓰레이션"
- "안정성"
- "PyTorch"
share_image: "/cubes/sequenced-lds-share.jpg"
last_modified_at: "2026-12-29"
alt: "해 질 녘의 정육면체 안뜰에서 로봇 팔이 고리를 기둥에 끼운다. 수백 개의 작은 빛과 탁자 위의 빛은 선형 시스템이 모든 것을 금색 목표로 끌어당기는 모습을 보여 주고, 손도 같은 규칙을 따른다"
use_title: "내 학습 코드에서 쓰기"
text: "<code>SequencedLDS</code>에서는 네트워크가 동작을 직접 내지 않습니다. 네트워크가 목표를 정하면, 학습된 선형 시스템 몇 개가 번갈아 로봇을 그곳으로 끌어당깁니다. 무엇을 학습하든 항상 목표 쪽으로만 당깁니다. 평범한 PyTorch 모듈이며 <a href=\"/ko/stagepolicy/\">stagepolicy</a> 패키지에 들어 있습니다."
code: |-
  from stagepolicy import SequencedLDS

  policy = SequencedLDS(
      obs=39, act=4, horizon=500,
      # 동작이 바꾸는 관측 항목:
      # 손의 x, y, z와 그리퍼
      state=[0, 1, 2, 3],
      # 한 스텝에 얼마나 바뀌는지
      scale=[0.01, 0.01, 0.01, -0.1])

  # 동작 다섯 개를 차례로 실행
  actions = policy(obs, t)
tested: "단계가 있는 작은 작업 세 가지를 세 번씩, 백만 스텝 동안 시행착오로 학습시켰습니다. 보통 네트워크는 아홉 번 모두 실패했고, <code>SequencedLDS</code>는 다섯 번 성공했습니다. 냄비 뚜껑 덮기 두 번, 상자를 벽 너머로 옮기기 두 번, 고리를 기둥에 끼우기 한 번입니다. 시연 데이터 백 개로 학습하면 고리 작업에서는 단연 좋았고(70%, 보통 네트워크는 12%), 밀기 작업에서는 뒤졌습니다(73%, 보통 네트워크는 100%)."
ask: "https://qureshinomaan.github.io/ko/stagepolicy/guide.txt 를 읽고 stagepolicy를 설치한 다음, 제 학습 스크립트에서 SequencedLDS를 시험해 주세요. 동작을 한 번에 하나씩 보내 보고 state와 scale에 무엇을 넣어야 하는지 알아내 주세요."
film: "영상의 정책은 이 패키지로 시행착오를 거쳐 작업을 배웠고, 새로운 출발 상태에서 93% 성공합니다. 작은 빛들은 손과 같은 규칙을 더 천천히 따릅니다. 방은 Stephane Agullo의 <a href=\"https://superspl.at/view?id=cdcec084\">가우시안 스플랫 아파트</a>(<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>)에서 가져왔습니다. 로봇 모델은 MuJoCo Menagerie의 것입니다."
faq:
- q: "순차 선형 동역학 시스템으로 이루어진 정책이란 무엇인가요?"
  a: "네트워크가 동작 대신 목표를 내놓습니다. 학습된 선형 시스템 몇 개, y' = R (y - goal) + push 가 번갈아 로봇을 목표로 끌어당깁니다. R은 항상 안정적이도록 만들어져 있어서 움직임이 부드럽고 목표에서 멈춥니다."
- q: "언제 쓰면 좋은가요?"
  a: "고리를 기둥에 끼울 때처럼 물건을 정확히 한 자리로 가져가야 할 때입니다. 좋은 시연 데이터가 충분하고 작업이 쉬우면 보통 네트워크로 충분할 때가 많습니다."
- q: "state와 scale에는 무엇을 넣나요?"
  a: "state는 동작이 바꾸는 관측 항목의 번호이고, scale은 동작이 1일 때 한 스텝에 얼마나 바뀌는지이며 단위는 관측과 같습니다. 한 차원에만 동작 1을 보내고 어떤 관측이 얼마나 바뀌는지 보면 알 수 있습니다."
---
