import { box, el, stats } from './dom.mjs';
import { fmt, G } from '../physics/units.mjs';

const sections = [
  ['단위와 좌표계', 'm = m차량 + m드라이버 · ω = RPM × 2π/60 · 1 PS = 735.49875 W · 1 G = 9.80665 m/s²',
    '내부 계산은 SI를 사용합니다. 차량 CG의 X는 전륜 차축 뒤쪽, Y는 중앙선에서 좌측, 높이는 지면 기준입니다. 트랙 곡률과 횡가속도는 좌회전이 양수입니다. 현가 단일 코너는 X 전방, Y 바깥쪽, Z 위쪽입니다.'],
  ['엔진·구동력', 'P = Tω · i = i₁ i기어 i최종 · i최종 = Z드리븐/Z드라이브 · v = ωr/i · Fₓ = ηTi/r',
    'P [W], T [N·m], ω [rad/s], r [m], η [무차원]. 토크 지도는 인접 RPM 사이에서 선형 보간합니다. 변속 기준은 동일 차속에서 다음 기어의 구동력이 현재 기어를 넘어가는 지점 또는 RPM 제한입니다. 직선 가속에서 변속 시간 동안 구동력을 0으로 두고, 출발에는 입력된 출발 RPM의 이상화 클러치 슬립을 적용합니다. 이 기준의 변속 RPM은 전 구간 최소 시간 최적해를 보장하지 않습니다.'],
  ['직선 가속·주행저항·제동거리', 'D = ½ρACᴅv² · Lᴅ = ½ρACₗv² · R = Cᵣᵣ(mg+Lᴅ) · maₓ = Fₓ − D − R · s정지 = ∫ v/|aₓ(v)| dv',
    'D는 항력, Lᴅ는 아래 방향 다운포스, R은 구름저항 [N]. 출발 시간과 거리는 0.01 s 시간 적분으로 구합니다. 주행저항 적용 최고 속도는 기어 구동력 포락선이 저항을 이길 수 있는 연속 속도 범위에서 구합니다. 제동거리에는 페달 반응 시간·제동압 상승 시간·노면 경사를 포함하지 않습니다.'],
  ['축하중·하중 이동·제동 배분', 'ΔFz = (maₓ + D)h/L · Fzf = mgf + ηfLᴅ − ΔFz · Fzr = mg + Lᴅ − Fzf',
    'f는 전륜 정적 하중 비율, ηf는 전륜 다운포스 비율, h는 CG 높이, L은 휠베이스입니다. 항력은 CG에 작용한다고 가정합니다. 횡하중 이동은 입력한 앞뒤 모멘트 배분 λ로 m aᵧ h λ/t를 좌우에 가감합니다. 양 패드 합산 유효 면적 Aₑ 입력 시 축 제동력 공급 한계는 2pAₑμpad r디스크/r타이어입니다. 전륜에는 총 제동력의 입력 바이어스 β가 적용됩니다.'],
  ['마찰타원·정상상태 조향', '(Fₓ/(μₓFz))² + (Fᵧ/(μᵧFz))² ≤ 1 · Fᵧf = fmaᵧ · aᵧ = v²κ · r요 = v/R',
    'μₓ·μᵧ는 고정 계수입니다. 모델은 축별 수직하중과 앞뒤 횡력의 정상상태 요 모멘트 평형을 적용합니다. AWD는 이상적인 구동 토크 배분을 가정합니다. G-G Diagram의 동역학 화면 구동 곡선은 타이어 한계이며 엔진 구동력은 파워트레인·랩에서 적용합니다. 선택 입력인 축 코너링 강성 Cα로 αf = Fᵧf/Cαf, αr = Fᵧr/Cαr를 구하는 선형 추정을 0.4 G 이하에서 표시합니다. 타이어 열, 하중 민감도, 실제 복합 슬립 곡선, 서스펜션 컴플라이언스는 모델 범위 밖입니다.'],
  ['거리 기반 랩 해석', 'κ = 4A삼각형/(abc) · vⱼ² = vᵢ² + 2aₓΔs · Δt = 2Δs/(vᵢ+vⱼ)',
    '부호 있는 3점 곡률로 코너링 속도 상한을 구합니다. Forward Pass는 구간 시작에서 가속 한계를, Backward Pass는 구간 끝에서 제동 한계를 적용합니다. 속도가 10⁻⁵ m/s 이내로 수렴하면 구간별 제약을 다시 확인합니다. 야우 자유도를 적분하지 않는 고정 경로 준정적 모델입니다. 기어 포락선을 사용하며 변속 동력 단절은 직선 가속에만 반영합니다. 요구량은 해당 구간에서 가용한 힘에 대한 비율로, 실제 TPS 또는 유압 센서 예측은 별도 보정이 필요합니다.'],
  ['더블 위시본 기구학', 'rᵢ = ‖pᵢ − qᵢ‖ − ℓᵢ = 0 · MR = −∂ℓ댐퍼/∂z휠 · k휠 = k스프링 × MR²',
    '단일 코너 강체 업라이트를 이동·회전시키며 위시본 4개 다리와 타이로드 및 선택 로드의 길이를 보존합니다. 휠센터 높이와 랙 이동을 지정해 수치 차분 자코비안의 감쇠 뉴턴법을 풉니다. 잔차·특이점·수렴 실패를 검사합니다. 푸시로드/풀로드는 업라이트 장착 기준이며 마찰, 부싱 변형, 롤센터, 좌우 휠 애커먼은 후속 범위입니다.'],
  ['검증 상태', '해석해와 자동 비교 · 실차 보정 대기',
    '정적 하중, 힘·모멘트 평형, 접지 타원, 공력, 속도, 엔진 일률, 일정 반경 랩 및 서스펜션 구속 잔차는 자동화 테스트에 포함됩니다. 실차 다이노·GPS·IMU에 대한 보정과 독립적인 잔차 비교가 필요합니다. 주행·제동 안전 판단은 실차 시험과 점검을 기준으로 하세요.'],
];

export function referenceView(vehicle, v) {
  const root = el('div', null, 'stack');
  for (const [title, formula, details] of sections)
    root.append(box(title, el('code', formula), el('p', details)));
  if (Number.isFinite(v.total) && Number.isFinite(v.front)) {
    root.append(box('현재 차량 수치 대입 · 정적 하중', el('p',
      `${vehicle.name} · ${fmt(v.total)} kg × ${G} m/s² = ${fmt(v.total * G)} N. 전륜은 ${fmt(v.front * 100)}%를 적용합니다.`),
    stats([['전륜', v.total * G * v.front, 'N'], ['후륜', v.total * G * (1 - v.front), 'N']])));
  }
  const sources = el('ul', null, 'clean-list');
  for (const [title, link] of [
    ['Milliken & Milliken, Race Car Vehicle Dynamics · 힘·모멘트, 하중 이동과 G-G', 'https://www.millikenresearch.com/rcvd.html'],
    ['Heilmeier et al., 2019, A Quasi-Steady-State Lap Time Simulation for Electrified Race Cars', 'https://doi.org/10.1109/ever.2019.8813646'],
    ['TUM FTM, laptime-simulation · 준정적 계산의 비교 참고 자료', 'https://github.com/TUMFTM/laptime-simulation'],
    ['OpenLAP · 점질량 랩타임 모델의 비교 참고 자료', 'https://www.mathworks.com/matlabcentral/fileexchange/75063-openlap-lap-time-simulator'],
  ]) {
    const item = el('li'), a = el('a', title);
    a.href = link; a.target = '_blank'; a.rel = 'noopener noreferrer';
    item.append(a); sources.append(item);
  }
  root.append(box('참고 문헌', sources));
  return root;
}
