---
layout: "paper-local"
lang: "zh"
paper: "arc-length-value-function"
order: 5
permalink: "/zh/papers/arc-length-value-function/"
title: "学习弧长价值函数：快速规划时间最优的抓取放置顺序"
breaks: "学习弧长价值函数：|快速规划|时间最优的|抓取放置顺序"
description: "机械臂先拿哪一个才最快？论文用一个小网络学习末端在两点之间移动时关节要走多远，据此实时规划抓取放置的顺序，并得到一种新的逆运动学方法。IJCNN 2023。"
keywords:
- "抓取放置"
- "顺序规划"
- "时间最优"
- "逆运动学"
- "价值函数"
- "关节空间"
- "机械臂"
- "车辆路径问题"
- "Franka"
- "UR5e"
- "xArm7"
share_image: "/cubes/arc-length-share.jpg"
last_modified_at: "2026-12-29"
alt: "黄昏时分的立方体房间，机械臂站在圆桌中央。彩色光表示从当前位置到桌上每一点，关节要走多远。一条白线从机械手向外扩散，它最先碰到的陶瓶就是下一个要拿的"
use_title: "用在你的机器人上"
text: "<code>order</code> 告诉你先做哪个任务，并给出每个停靠点的关节角。它只需要 numpy，不用训练，也不用仿真器。自带 Franka Panda、UR5e、xArm7 和 Kinova Gen3，其他机械臂从 URDF 文件加载。它是 <a href=\"/zh/tablework/\">tablework</a> 工具包的一部分。"
code: |-
  from tablework import order

  # x, y, z，单位是米，机器人基座坐标系
  jobs = [(pick, place), (pick, place)]
  plan = order("franka", jobs)

  plan.order     # 哪个任务排在第几
  plan.joints    # 每个停靠点的关节角
tested: "300 张仿真桌面，每张 10 个随机任务：和通常的做法（选机械手路程最短的顺序）相比，关节的行程平均减少 11%。最好的一张桌面减少了 37%，最差的没有减少。论文里的价值函数方法在这里写作 <code>how=\"learned\"</code>，平均减少 10%。它不检查碰撞，也还没有控制过真机。"
ask: "请阅读 https://qureshinomaan.github.io/zh/tablework/guide.txt ，安装 tablework，告诉我 UR5e 应该按什么顺序完成 jobs.json 里的抓取放置任务，并给出关节角。"
film: "影片里的颜色就是学到的价值函数，顺序也由它给出。这张桌面是从 50 万张随机桌面里挑出来的，差别特别明显：关节走 9.1 弧度，而通常的做法要 16.0 弧度。房间取自 Stephane Agullo 的<a href=\"https://superspl.at/view?id=cdcec084\">高斯泼溅公寓</a>（<a href=\"https://creativecommons.org/licenses/by/4.0/\">CC BY 4.0</a>）。机器人模型来自 MuJoCo Menagerie。"
faq:
- q: "机械臂按什么顺序抓取最快？"
  a: "按关节行程最短的顺序。这往往不是机械手路程最短的顺序，因为桌面上很近的两个点，对关节来说可能很远。论文让一个小网络学会这种距离，再用它来规划。Python 里可以用 tablework 的 order，支持 Franka Panda、UR5e、xArm7、Kinova Gen3 和你自己的 URDF。"
- q: "为什么不直接按直线距离排序？"
  a: "执行时间取决于关节怎么动，而任务是用末端位置描述的。两者之间没有解析关系，按直线距离排序会忽略这一点，让机械臂多走路。"
- q: "我的机械臂不在列表里怎么办？"
  a: "用 Arm.load(\"my_robot.urdf\", hand=\"tool0\", tool=(0, 0, 0.12)) 加载它的 URDF，也可以用 MuJoCo 文件。先把 arm.where(arm.home) 和真机示教器上的读数对一下，再继续。"
---
