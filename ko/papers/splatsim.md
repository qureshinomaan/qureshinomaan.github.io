---
layout: "paper-local"
lang: "ko"
paper: "splatsim"
order: 1
permalink: "/ko/papers/splatsim/"
title: "SplatSim: 가우시안 스플래팅을 이용한 RGB 매니퓰레이션 정책의 제로샷 Sim2Real 전이"
breaks: "SplatSim: 가우시안 스플래팅을 이용한 RGB 매니퓰레이션 정책의 제로샷 Sim2Real 전이"
description: "SplatSim은 로봇 시뮬레이터의 화면을 3D 가우시안 스플래팅(3DGS)으로 그립니다. 그래서 시뮬레이션 RGB 이미지로 학습한 매니퓰레이션 정책을 추가 학습 없이 실제 로봇에 옮길 수 있습니다(ICRA 2025). UR5, Franka, 양팔 YAM, ALOHA 2, SO-101을 바로 써 볼 수 있고, 실제 로봇을 스캔해 LeRobot 학습 데이터로 바꿀 수도 있습니다."
keywords:
- "SplatSim"
- "가우시안 스플래팅"
- "3DGS"
- "로봇 시뮬레이션"
- "Sim2Real"
- "Real2Sim"
- "합성 데이터"
- "모방학습"
- "LeRobot"
- "피지컬 AI"
- "Franka"
- "UR5"
- "ALOHA 2"
- "SO-101"
share_image: "/images/splatsim-share.jpg"
last_modified_at: "2026-12-29"
alt: "정육면체 모양의 방 다섯 개. 방마다 탁자 옆에 로봇이 있다. 식당의 ALOHA 2, 거실의 Franka Panda, 테라스의 양팔 YAM, 실제 연구실의 UR5, 부엌의 SO-101"
use_title: "직접 써 보기"
text: "<code>splatsim</code>은 일반 컴퓨터에서 돌아가는 작은 도구이며 GPU가 필요 없습니다. 로봇의 자세를 잡아 사진을 찍고, 작업하는 모습을 영상으로 만들고, LeRobot 데이터셋을 만들고, 실제 로봇을 가우시안 스플랫으로 스캔한 것을 움직이는 로봇으로 바꿀 수 있습니다."
code: |-
  # 자세를 잡고 사진 찍기 (각도 단위는 도)
  splatsim image --robot franka --deg "0 -20 0 -135 0 115 45" --objects apple,plate --out franka.png

  # 픽 앤 플레이스 에피소드를 LeRobot 데이터셋으로
  splatsim data --robot yam --task "put the apple on the plate" --episodes 10 --out my_data

  # 실제 로봇 스캔을 움직이는 로봇으로
  splatsim scan --splat point_cloud.ply --robot ur5 --deg "0 -90 90 -90 -90 0" --out my_ur5
tested: "로봇은 정말로 물건을 잡습니다. 접촉과 마찰은 MuJoCo가 계산하고, 실패한 시도는 버립니다. CPU 코어 두 개로 에피소드 하나에 30초쯤 걸립니다. 스캔 기능은 논문에서 쓴 실제 UR5 스캔과, 로봇 다섯 종류를 시뮬레이션으로 스캔한 것으로 시험했습니다. 이 도구의 데이터로 정책을 학습해 실제 로봇에서 시험한 사람은 아직 없습니다. 논문의 결과는 논문 자체의 과정으로 얻은 것입니다."
ask: "https://qureshinomaan.github.io/ko/splatsim/guide.txt 를 읽고 SplatSim을 설치한 다음, 양팔 YAM이 사과를 접시에 놓는 에피소드 10개를 LeRobot 데이터셋으로 만들고 미리보기 그림을 보여 주세요."
film: "방 네 개는 Stephane Agullo의 <a href=\"https://superspl.at/view?id=cdcec084\">가우시안 스플랫 아파트</a>(<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>)에서 가져왔습니다."
faq:
- q: "SplatSim은 무엇인가요?"
  a: "가우시안 스플래팅을 로봇 시뮬레이터의 기본 렌더링 방식으로 쓰는 프레임워크입니다. 기존의 메시 대신 스플랫을 써서, RGB 이미지를 입력으로 받는 매니퓰레이션 정책의 Sim2Real 격차를 줄입니다."
- q: "논문에서 제로샷 전이 성능은 어느 정도였나요?"
  a: "SplatSim에서 학습하고 추가 학습 없이 실제 로봇에 올린 정책의 평균 성공률은 86.25%였습니다. 실제 데이터로 학습한 정책은 97.5%였습니다."
- q: "제 로봇을 가우시안 스플랫으로 스캔해서 시뮬레이션으로 바꾸려면 어떻게 하나요?"
  a: "로봇 주위를 돌며 영상을 찍고 3D 가우시안 스플래팅을 학습시킨 다음, splatsim scan --splat point_cloud.ply --robot ur5 를 실행하면서 스캔할 때의 관절 각도를 --deg 로 넘깁니다. 스캔의 크기와 방향은 상관없습니다. 탁자와 로봇을 스스로 찾아내고, 모든 가우시안에 어느 링크에 속하는지 표시합니다."
- q: "어떤 로봇을 지원하나요?"
  a: "Robotiq 그리퍼가 달린 UR5, Franka Panda, I2RT의 양팔 YAM, ALOHA 2, SO-101이 들어 있습니다. 다른 팔은 URDF나 MuJoCo 파일로 불러와 자세를 잡고 사진을 찍을 수 있습니다. 픽 앤 플레이스 작업은 아직 이 다섯 로봇에서만 됩니다."
- q: "실제 로봇 없이도 학습 데이터를 만들 수 있나요?"
  a: "네. splatsim data 는 MuJoCo로 잡는 동작을 시뮬레이션해 성공한 것만 남기고, 모든 카메라 화면을 가우시안 스플랫으로 그려 LeRobot v3.0 데이터셋으로 저장합니다."
---
