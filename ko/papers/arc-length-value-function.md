---
layout: "paper-local"
lang: "ko"
paper: "arc-length-value-function"
order: 5
permalink: "/ko/papers/arc-length-value-function/"
title: "호 길이 가치 함수 학습: 시간 최적 픽 앤 플레이스 순서의 빠른 계획"
breaks: "호 길이 가치 함수 학습: 시간 최적 픽 앤 플레이스 순서의 빠른 계획"
description: "로봇 팔은 무엇부터 집어야 가장 빠를까요? 논문은 손끝이 두 점 사이를 움직일 때 관절이 얼마나 움직여야 하는지를 작은 네트워크에 학습시키고, 이것으로 픽 앤 플레이스 순서를 실시간으로 계획하며 새로운 역기구학 방법도 얻습니다. IJCNN 2023."
keywords:
- "픽 앤 플레이스"
- "작업 순서 계획"
- "시간 최적"
- "역기구학"
- "가치 함수"
- "관절 공간"
- "로봇 팔"
- "차량 경로 문제"
- "Franka"
- "UR5e"
- "xArm7"
share_image: "/cubes/arc-length-share.jpg"
last_modified_at: "2026-12-29"
alt: "해 질 녘의 정육면체 방에서 로봇 팔이 둥근 탁자 한가운데 서 있다. 색이 있는 빛은 지금 자리에서 탁자의 각 지점까지 관절이 얼마나 움직여야 하는지 나타낸다. 손끝에서 흰 선이 퍼져 나가고, 가장 먼저 닿은 토기 꽃병을 다음에 집는다"
use_title: "내 로봇에서 쓰기"
text: "<code>order</code>는 어떤 작업부터 할지와, 멈추는 자리마다 필요한 관절 각도를 알려 줍니다. numpy만 있으면 되고 학습도 시뮬레이터도 필요 없습니다. Franka Panda, UR5e, xArm7, Kinova Gen3가 들어 있고, 다른 팔은 URDF 파일로 불러옵니다. <a href=\"/ko/tablework/\">tablework</a> 패키지에 들어 있습니다."
code: |-
  from tablework import order

  # x, y, z (미터, 로봇 베이스 좌표계)
  jobs = [(pick, place), (pick, place)]
  plan = order("franka", jobs)

  plan.order     # 어떤 작업을 몇 번째에 할지
  plan.joints    # 멈추는 자리마다의 관절 각도
tested: "무작위 작업 10개가 놓인 시뮬레이션 탁자 300개에서, 흔한 방법(손끝의 이동이 가장 짧은 순서)보다 관절이 움직이는 양이 평균 11% 줄었습니다. 가장 좋은 탁자는 37% 줄었고, 가장 나쁜 탁자는 줄지 않았습니다. 논문의 가치 함수 방법은 <code>how=\"learned\"</code>로 쓸 수 있고 평균 10% 줄어듭니다. 충돌은 검사하지 않으며, 실제 로봇에서는 아직 시험하지 않았습니다."
ask: "https://qureshinomaan.github.io/ko/tablework/guide.txt 를 읽고 tablework를 설치한 다음, UR5e가 jobs.json의 픽 앤 플레이스 작업을 어떤 순서로 해야 하는지 관절 각도와 함께 알려 주세요."
film: "영상의 색은 학습한 가치 함수이고, 순서도 그것이 정했습니다. 이 탁자는 무작위 탁자 50만 개 가운데 차이가 특히 뚜렷한 것을 골랐습니다. 관절이 9.1 라디안만 움직이며, 흔한 방법으로는 16.0 라디안입니다. 방은 Stephane Agullo의 <a href=\"https://superspl.at/view?id=cdcec084\">가우시안 스플랫 아파트</a>(<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>)에서 가져왔습니다. 로봇 모델은 MuJoCo Menagerie의 것입니다."
faq:
- q: "로봇 팔은 어떤 순서로 집어야 가장 빠른가요?"
  a: "관절이 가장 적게 움직이는 순서입니다. 손끝의 이동이 가장 짧은 순서와는 다를 때가 많습니다. 탁자 위에서는 가까운 두 점도 관절에게는 멀 수 있기 때문입니다. 논문은 작은 네트워크에 이 거리를 학습시켜 계획에 씁니다. 파이썬에서는 tablework의 order를 쓰면 되고, Franka Panda, UR5e, xArm7, Kinova Gen3와 직접 준비한 URDF를 지원합니다."
- q: "그냥 직선거리 순서로 하면 안 되나요?"
  a: "걸리는 시간은 관절의 움직임이 정하는데, 작업은 손끝의 위치로 주어집니다. 둘을 잇는 간단한 식은 없습니다. 직선거리로 순서를 정하면 이 차이를 무시하게 되어 팔이 더 많이 움직입니다."
- q: "제 로봇 팔이 목록에 없으면요?"
  a: "Arm.load(\"my_robot.urdf\", hand=\"tool0\", tool=(0, 0, 0.12)) 로 URDF를 불러옵니다. MuJoCo 파일도 됩니다. 계속하기 전에 arm.where(arm.home) 값을 실제 로봇이 표시하는 값과 비교해 보세요."
---
