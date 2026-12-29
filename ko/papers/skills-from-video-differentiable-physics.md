---
layout: "paper-local"
lang: "ko"
paper: "skills-from-video-differentiable-physics"
order: 6
permalink: "/ko/papers/skills-from-video-differentiable-physics/"
title: "근사적인 미분 가능 물리를 이용한 영상 기반 물체 조작 스킬 학습"
breaks: "근사적인 미분 가능 물리를 이용한 영상 기반 물체 조작 스킬 학습"
description: "영상 하나만 보고 로봇이 같은 조작을 하게 합니다. 미분 가능한 렌더링과 근사적인 미분 가능 물리로 손과 물체가 공간에서 어떻게 움직였는지 복원하고, 로봇이 그 움직임을 따라 합니다. IROS 2022."
keywords:
- "영상에서 학습"
- "미분 가능 물리"
- "미분 가능 렌더링"
- "모방학습"
- "단안 영상"
- "물체 조작"
- "로봇 팔"
- "SAM 2"
share_image: "/cubes/skills-from-video-share.jpg"
last_modified_at: "2026-12-29"
alt: "해 질 녘의 정육면체 거실. 텔레비전에서 손이 상자를 다른 상자 위에 올려놓는 영상이 나온다. 탁자 위의 빛나는 상자들은 순간마다 상자가 어디 있었는지 보여 주고, 옆에는 작은 금색 카메라가 있다. 로봇 팔이 같은 동작을 되풀이한다"
use_title: "내 로봇에서 쓰기"
text: "<code>watch</code>는 누군가 물건을 옮기는 영상을 보고 로봇이 따라 할 수 있는 경로를 알려 줍니다. 영상은 물건이 어느 방향에 있는지 알려 주고, 물리 법칙은 얼마나 떨어져 있는지 알려 줍니다. 상자는 공중에 떠 있지 않고, 아무도 잡고 있지 않으면 가만히 있기 때문입니다. 영상은 먼저 마스크로 바꿔야 합니다(예를 들어 SAM 2로). <a href=\"/ko/tablework/\">tablework</a> 패키지에 들어 있고 numpy만 있으면 됩니다."
code: |-
  from tablework import Arm, watch

  # masks: 1은 손, 2는 물건
  # size: 물건의 크기 (미터)
  seen = watch("masks/",
               size=(0.07, 0.07, 0.07))

  # 같은 동작을 내 로봇 앞에서
  way = seen.between(pick, place)
  joints = Arm("franka").follow(way)
tested: "합성 영상 200개에서 오차는 보통 4 mm였고, 카메라가 얼마나 기울었는지도 스스로 알아내야 할 때는 9 mm였습니다. 계산은 1초쯤 걸립니다. 상자와 원기둥만 다루는 작은 재구현이며, 논문의 방법은 장면 전체를 렌더링하고 손과 물체의 움직임도 시뮬레이션합니다. 그 방법이 필요하면 <a href=\"https://github.com/petrikvladimir/video_skills_learning_with_approx_physics\">저자들의 코드</a>를 보세요."
ask: "https://qureshinomaan.github.io/ko/tablework/guide.txt 를 읽고 tablework를 설치한 다음, SAM 2로 제 영상에서 손과 상자를 분리하고, 제 Franka가 같은 동작을 하는 관절 각도를 알려 주세요."
film: "텔레비전 속 영상은 합성한 것이고, 과정을 볼 수 있도록 상자의 위치를 한 단계씩 찾아가는 모습을 담았습니다. 방은 Stephane Agullo의 <a href=\"https://superspl.at/view?id=cdcec084\">가우시안 스플랫 아파트</a>(<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>)에서 가져왔습니다. 로봇 모델은 MuJoCo Menagerie의 것입니다."
faq:
- q: "로봇이 영상 하나로 어떻게 조작을 배우나요?"
  a: "손과 물체가 공간의 어디에 있었는지 알아낸 다음 그 경로를 되풀이합니다. 카메라 한 대로는 거리를 알 수 없으므로 논문은 물리를 더합니다. 중력, 마찰, 접촉을 따지면 실제로 가능한 움직임만 남습니다. 연구 코드는 https://github.com/petrikvladimir/video_skills_learning_with_approx_physics 에 있습니다."
- q: "watch를 쓰려면 무엇을 준비해야 하나요?"
  a: "프레임마다의 마스크(손은 1, 옮기는 물건은 2, 마지막에 올려놓는 다른 물건은 3), 물건의 크기, 카메라의 화각입니다. 휴대폰은 가로로 찍으면 약 65도, 세로로 찍으면 약 50도입니다. 카메라는 움직이지 않아야 하고, 물건은 똑바로 선 채로 옮겨야 합니다."
---
