---
layout: "paper-local"
lang: "ko"
paper: "imagine2servo"
order: 2
permalink: "/ko/papers/imagine2servo/"
title: "Imagine2Servo: 확산 모델이 목표 이미지를 그려 주는 지능형 비주얼 서보잉"
breaks: "Imagine2Servo: 확산 모델이 목표 이미지를 그려 주는 지능형 비주얼 서보잉"
description: "Imagine2Servo는 로봇이 다음에 무엇을 보게 될지 먼저 상상하게 합니다. 파인튜닝한 이미지 편집 확산 모델이 지금의 카메라 화면과 글로 된 지시를 받아 다음 중간 목표 이미지를 그리고, 비주얼 서보잉이 카메라 화면이 그것과 같아질 때까지 로봇을 움직입니다. 목표 이미지를 미리 준비할 필요가 없습니다. IROS 2024(구두 발표)."
keywords:
- "Imagine2Servo"
- "비주얼 서보잉"
- "확산 모델"
- "목표 이미지 생성"
- "중간 목표"
- "InstructPix2Pix"
- "월드 모델"
- "언어 지시"
- "로봇 매니퓰레이션"
- "피지컬 AI"
- "옵티컬 플로우"
share_image: "/cubes/imagine2servo-share.jpg"
last_modified_at: "2026-12-29"
alt: "해 질 녘의 정육면체 식당에 로봇 팔이 있다. 금색 테두리는 카메라가 다음에 보아야 할 장면을, 색이 있는 빛은 화면 속 물체가 아직 어느 쪽으로 움직여야 하는지를 나타내며, 상상한 장면의 그림이 벽에 걸려 있다. 받침에는 go to the cactus(선인장으로 가)라고 적혀 있다"
use_title: "내 로봇에서 쓰기"
text: "<code>Imagine</code>은 논문의 반복 과정을 그대로 구현한 것이며, 이미지 모델은 원하는 것을 고르면 됩니다. 모델이 카메라에 다음에 보일 장면을 그립니다. 패키지는 가까운 곳에서 정말 그렇게 보일 수 있는지 확인하고, 그렇게 보일 때까지 로봇을 움직입니다. 그러면 모델이 다음 장면을 그립니다. <a href=\"/ko/rtvs/\">rtvs</a> 패키지에 들어 있습니다."
code: |-
  from rtvs import Imagine, Setup

  def draw(picture, words):
      ...    # 이미지 편집 모델이면 무엇이든

  setup = Setup.load("robot.json")
  robot = Imagine(draw, setup)
  while not robot.done:
      v = robot(look(), "go to the red mug")
      send_speeds(v)
tested: "이미지 모델 대신 연습용 방이 그림을 그리고 일부러 조금 망가뜨린 시험에서, 8번 모두 도착했고 오차는 보통 2 cm였습니다. 이미지 모델은 패키지에 들어 있지 않습니다. <code>rtvs pairs</code>는 녹화한 영상을 InstructPix2Pix(논문에서 쓴 모델) 학습용 이미지 쌍으로 바꾸고, <code>from_diffusers</code>는 학습한 모델을 연결합니다. 지금까지는 시뮬레이션에서만 시험했고 실제 로봇에서는 아직 시험하지 않았습니다."
ask: "https://qureshinomaan.github.io/ko/rtvs/guide.txt 의 5절을 읽어 주세요. 이미지 모델 역할은 당신이 합니다. 사진 now.png를 보고 빨간 머그잔에 20 cm 더 다가갔을 때의 장면을 그린 다음, rtvs possible 로 확인하고, 로봇에 무엇을 보내야 하는지 rtvs step 으로 알려 주세요."
film: "영상 속 “다음 장면”은 이미지 모델 대신 방 자체를 렌더링해서 조금 망가뜨린 것입니다. 방은 Stephane Agullo의 <a href=\"https://superspl.at/view?id=cdcec084\">가우시안 스플랫 아파트</a>(<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>)에서 가져왔습니다. 로봇 모델은 MuJoCo Menagerie의 것입니다."
faq:
- q: "제 로봇에서 Imagine2Servo를 돌리려면 어떻게 하나요?"
  a: "파이썬 패키지 rtvs의 Imagine을 쓰면 됩니다. 이미지 편집 모델은 직접 준비해야 합니다. 예를 들어 논문처럼 직접 녹화한 영상으로 InstructPix2Pix를 학습시킵니다. 학습용 이미지 쌍을 만들고, 그린 그림을 확인하고, 카메라에 그 장면이 보일 때까지 로봇을 움직이는 일은 패키지가 합니다. 논문의 연구 코드는 https://github.com/pranjali-pathre/Imagine2Servo 에 있습니다."
- q: "이미지 생성 모델로 어떻게 로봇을 제어하나요?"
  a: "동작이 아니라 목표를 상상하게 합니다. Imagine2Servo에서는 시연 데이터로 파인튜닝한 InstructPix2Pix가 지금의 화면과 지시를 보고 목표로 가는 길의 다음 장면을 그립니다. 그러면 비주얼 서보잉 제어기 RTVS가 카메라에 그 장면이 보일 때까지 로봇을 움직입니다. 상상한 목표가 더 이상 바뀌지 않을 때까지 두 단계를 되풀이합니다."
- q: "Imagine2Servo는 월드 모델인가요?"
  a: "엄밀히 말하면 아니지만 가까운 관계입니다. 월드 모델처럼 미래의 관측을 예측합니다. 확산 모델이 지금의 카메라 화면과 글로 된 지시를 받아 로봇이 다음에 보게 될 장면을 만들어 냅니다. 다만 가능한 동작마다 결과를 예측하지는 않고, 동작은 비주얼 서보잉 제어기가 구합니다. 논문에서는 이를 visual foresight model이라고 부릅니다."
- q: "VLA(시각-언어-행동) 모델과는 무엇이 다른가요?"
  a: "VLA 모델은 이미지와 언어를 바로 로봇 동작으로 바꿉니다. Imagine2Servo는 다음 중간 목표의 이미지로 바꾸고, 동작은 서보 제어기에 맡깁니다. 로봇이 움직이기 전에 사람이 그 중간 목표를 눈으로 확인할 수 있습니다."
- q: "성능은 어느 정도인가요?"
  a: "논문의 RLBench 도달 작업에서 성공률은 카메라 한 대로 0.65, 여러 시점으로 0.75였고, 중간 목표를 상상하지 않는 RTVS는 0.25였습니다. 실제 xArm7에서는 모양 분류를 10번 중 8번, 쌓기를 10번 중 7번 성공했습니다."
---
