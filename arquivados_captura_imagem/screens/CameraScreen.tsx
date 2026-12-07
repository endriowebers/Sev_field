import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Modal,
  Image,
  ActivityIndicator,
  Dimensions,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as FileSystem from 'expo-file-system/legacy';
import { useIsFocused } from '@react-navigation/native';
import {
  Camera,
  useCameraDevice,
  useCameraPermission,
  usePhotoOutput,
  CameraRef,
} from 'react-native-vision-camera';
import Animated, {
  useAnimatedSensor,
  SensorType,
  useAnimatedStyle,
  useAnimatedReaction,
  useSharedValue,
  withSpring,
  runOnJS,
} from 'react-native-reanimated';
import { theme } from '../theme';
import { useExperimentStore } from '../store/useExperimentStore';
import { db } from '../database';
import { HierarchicalTask, StratumLevel, generateCartesianTasks } from '../types/stratification';
import { detectArucoMarkers, DetectedArucoMarker } from '../utils/arucoDetector';
import { saveApprovedPhotoToPackage, syncExperimentPackageFiles } from '../utils/packageManager';

interface StratConfig {
  level_name: string;
  levels_json: string;
  sublevel_name: string;
  samples_per_level: number;
  include_leaf_surface: number;
  hierarchy_json?: string;
}

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
const isTablet = Math.min(SCREEN_WIDTH, SCREEN_HEIGHT) >= 600;

export default function CameraScreen({ navigation }: any) {
  const { currentExperimentId, currentExperimentName, activePlotInfo, shutterMode, setShutterMode } = useExperimentStore();

  // Câmera nativa e permissões
  const isFocused = useIsFocused();
  const { hasPermission, requestPermission } = useCameraPermission();
  const device = useCameraDevice('back');
  const photoOutput = usePhotoOutput();
  const cameraRef = useRef<CameraRef>(null);

  const outputs = useMemo(() => [photoOutput], [photoOutput]);

  // Solicita permissão da câmera nativa automaticamente ao entrar na tela
  useEffect(() => {
    if (!hasPermission) {
      requestPermission();
    }
  }, [hasPermission, requestPermission]);

  // Sensor Real de Gravidade para Nível Ortogonal (90° em relação à prancheta)
  const gravitySensor = useAnimatedSensor(SensorType.GRAVITY, {
    interval: 50,
  });
  const accelerometer = gravitySensor;

  // Estados de Nível e Inclinação
  const [isLeveled, setIsLeveled] = useState(false);
  const [isOpticalLeveled, setIsOpticalLeveled] = useState(false);
  const [tiltAngle, setTiltAngle] = useState(0);
  const [levelTolerance, setLevelTolerance] = useState<'optical' | 'standard' | 'flexible' | 'free'>('flexible');
  const [shutterCountdown, setShutterCountdown] = useState<number | null>(null);

  // Valores animados da bolha para o Nível Óptico pelo ArUco (Reanimated - 60 FPS na UI thread)
  const opticalBubbleX = useSharedValue(0);
  const opticalBubbleY = useSharedValue(0);
  const opticalIsAligned = useSharedValue(false);

  // Detecção Real do Marcador ArUco
  const [isArucoDetected, setIsArucoDetected] = useState(false);
  const [detectedMarkers, setDetectedMarkers] = useState<DetectedArucoMarker[]>([]);
  const [lastDetectedId, setLastDetectedId] = useState<number | null>(null);
  const [arucoRequirement, setArucoRequirement] = useState<'required' | 'free'>('required');
  const isArucoProcessingRef = useRef(false);

  // Constantes de Sustentação Temporal (Evita piscar/re-bloqueio instantâneo por micro-tremores)
  const LEVEL_HOLD_MS = 3000; // Mantém a liberação estável por 3.0 segundos após alinhado
  const ARUCO_HOLD_MS = 1500; // Mantém a detecção do ArUco por 1.5s mesmo em caso de foco momentâneo

  // Refs para amortecimento suave (EMA) e histerese temporal sem acionar re-renders do React
  const smoothedTiltRef = useRef(0);
  const lastReportedTiltRef = useRef(-1);
  const lastTiltStateUpdateRef = useRef(0);

  const lastGravityLeveledTimeRef = useRef(0);
  const lastOptLeveledTimeRef = useRef(0);
  const lastArucoDetectedTimeRef = useRef(0);

  const isLeveledRef = useRef(false);
  const isOptLeveledRef = useRef(false);
  const isArucoDetectedRef = useRef(false);
  const detectedMarkersRef = useRef<DetectedArucoMarker[]>([]);

  // Critérios de liberação da foto com histerese e carência temporal
  const isArucoOk = arucoRequirement === 'free' || isArucoDetected;

  const isLevelOk =
    levelTolerance === 'free'
      ? true
      : levelTolerance === 'optical'
      ? (isArucoDetected && isOpticalLeveled)
      : isLeveled;

  const isShutterReady = isArucoOk && isLevelOk;

  // Menu de Ajustes Rápidos durante a captura
  const [showQuickSettingsModal, setShowQuickSettingsModal] = useState(false);

  // Lista de tarefas da parcela
  const [tasks, setTasks] = useState<HierarchicalTask[]>([]);
  const [currentTaskIndex, setCurrentTaskIndex] = useState(0);

  // Modal de Confirmação de Qualidade
  const [capturedPhotoUri, setCapturedPhotoUri] = useState<string | null>(null);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [isFullscreenPreview, setIsFullscreenPreview] = useState(false);

  const autoCaptureTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Loop de detecção do marcador ArUco em tempo real (~350ms) com histerese de retenção
  useEffect(() => {
    if (!hasPermission || !isFocused || showReviewModal || showQuickSettingsModal) {
      return;
    }

    let isMounted = true;
    const interval = setInterval(async () => {
      if (isArucoProcessingRef.current || !cameraRef.current) return;
      isArucoProcessingRef.current = true;

      try {
        const snapshot = await cameraRef.current.takeSnapshot();
        if (!snapshot || !isMounted) return;

        // Preserva a proporção exata da câmera do dispositivo (evita distorção dos marcadores quadrados)
        const snapW = snapshot.width || 1440;
        const snapH = snapshot.height || 2304;
        let targetW = 270;
        let targetH = 270;
        if (snapW <= snapH) {
          targetW = 270;
          targetH = Math.round(270 * (snapH / snapW));
        } else {
          targetH = 270;
          targetW = Math.round(270 * (snapW / snapH));
        }

        const resized = snapshot.resize(targetW, targetH);
        const raw = resized.toRawPixelData();
        const markers = detectArucoMarkers(
          new Uint8Array(raw.buffer),
          raw.width,
          raw.height,
          raw.pixelFormat
        );

        if (isMounted) {
          const now = Date.now();
          if (markers.length > 0) {
            lastArucoDetectedTimeRef.current = now;
            detectedMarkersRef.current = markers;

            // Só dispara re-render do React se o status de detecção mudou
            if (!isArucoDetectedRef.current) {
              isArucoDetectedRef.current = true;
              setIsArucoDetected(true);
            }

            if (markers[0].id !== lastDetectedId) {
              setLastDetectedId(markers[0].id);
            }

            // Atualiza array de marcadores apenas se os IDs mudaram (evita re-renderizar a tela a cada 350ms)
            const prevIds = detectedMarkers.map((m) => m.id).join(',');
            const newIds = markers.map((m) => m.id).join(',');
            if (prevIds !== newIds) {
              setDetectedMarkers(markers);
            }

            const opt = markers[0].opticalAlignment;
            if (opt) {
              // Histerese óptica com carência de 2.5s:
              // Desbloqueia quando tiltDegrees <= 16°
              // Mantém desbloqueado até 22° se dentro da carência de 2.5s
              const isOptStrict = opt.tiltDegrees <= 16;
              if (isOptStrict) {
                lastOptLeveledTimeRef.current = now;
              }
              const isOptHolding = (now - lastOptLeveledTimeRef.current) < LEVEL_HOLD_MS && opt.tiltDegrees <= 22;
              const optOk = isOptStrict || isOptHolding;

              if (optOk !== isOptLeveledRef.current) {
                isOptLeveledRef.current = optOk;
                setIsOpticalLeveled(optOk);
              }

              // Reanimated shared values atualizam na UI thread a 60 FPS sem re-renderizar o React
              opticalBubbleX.value = withSpring(Math.max(-22, Math.min(22, -opt.roll * 90)));
              opticalBubbleY.value = withSpring(Math.max(-22, Math.min(22, opt.pitch * 90)));
              opticalIsAligned.value = optOk;
            }
          } else {
            // Retém a detecção por 1.5s antes de apagar (evita piscar com trepidação momentânea)
            if (now - lastArucoDetectedTimeRef.current > ARUCO_HOLD_MS) {
              if (isArucoDetectedRef.current) {
                isArucoDetectedRef.current = false;
                setIsArucoDetected(false);
                setDetectedMarkers([]);
              }
              if (isOptLeveledRef.current) {
                isOptLeveledRef.current = false;
                setIsOpticalLeveled(false);
              }
              opticalBubbleX.value = withSpring(0);
              opticalBubbleY.value = withSpring(0);
              opticalIsAligned.value = false;
            }
          }
        }
      } catch (err: any) {
        // Normal durante transições ou montagem inicial
      } finally {
        isArucoProcessingRef.current = false;
      }
    }, 350);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [hasPermission, isFocused, showReviewModal, showQuickSettingsModal, lastDetectedId, detectedMarkers]);

  // 1. Carrega configuração de estratificação (Multi-Nível ou Legada) e constrói a lista de tarefas
  useEffect(() => {
    if (!currentExperimentId || !activePlotInfo) return;

    try {
      const strat = db.getFirstSync<StratConfig>(
        'SELECT * FROM stratifications WHERE experiment_id = ?',
        currentExperimentId
      );

      let generatedTasks: HierarchicalTask[] = [];

      // Se houver hierarquia multi-nível salva
      if (strat?.hierarchy_json) {
        try {
          const parsedLevels: StratumLevel[] = JSON.parse(strat.hierarchy_json);
          generatedTasks = generateCartesianTasks(parsedLevels);
        } catch (e) {
          console.error('Erro ao ler hierarchy_json:', e);
        }
      }

      // Fallback para esquemas antigos de 2 níveis
      if (generatedTasks.length === 0 && strat) {
        const strata: string[] = strat.levels_json
          ? JSON.parse(strat.levels_json)
          : ['Baixeiro', 'Médio', 'Superior'];
        const samplesCount = strat.samples_per_level || 3;
        const subName = strat.sublevel_name || 'Folha';
        const hasSurface = strat.include_leaf_surface === 1;

        const fallbackLevels: StratumLevel[] = [
          {
            id: 'lvl_1',
            name: strat.level_name || 'Estrato',
            type: 'custom',
            items: strata,
          },
          {
            id: 'lvl_2',
            name: subName,
            type: 'numeric',
            prefix: subName,
            numericCount: samplesCount,
            items: Array.from({ length: samplesCount }, (_, i) => `${subName} ${i + 1}`),
          },
        ];

        if (hasSurface) {
          fallbackLevels.push({
            id: 'lvl_3',
            name: 'Face Foliar',
            type: 'custom',
            items: ['Adaxial', 'Abaxial'],
          });
        }

        generatedTasks = generateCartesianTasks(fallbackLevels);
      }

      setTasks(generatedTasks);

      // Checa quantas já foram salvas para retomar de onde parou
      const completedCount =
        db.getFirstSync<{ count: number }>(
          'SELECT count(*) as count FROM captures WHERE plot_id = ?',
          activePlotInfo.id
        )?.count || 0;

      setCurrentTaskIndex(Math.min(completedCount, Math.max(0, generatedTasks.length - 1)));
    } catch (err) {
      console.error('Erro ao carregar estratificação:', err);
    }
  }, [currentExperimentId, activePlotInfo]);

  // 2. Monitoramento contínuo em tempo real do Nível Ortogonal pela Gravidade Real com amortecimento e histerese
  useEffect(() => {
    if (!isFocused || showReviewModal || showQuickSettingsModal) return;

    const levelInterval = setInterval(() => {
      try {
        const { x, y, z } = accelerometer.sensor.value;
        const total = Math.sqrt(x * x + y * y + z * z) || 9.81;
        const horiz = Math.sqrt(x * x + y * y);
        const ratio = Math.min(1, horiz / total);
        const rawDeg = (Math.asin(ratio) * 180) / Math.PI;

        // 1. Filtro Exponencial de Média Móvel (EMA) para amortecer tremores da mão
        smoothedTiltRef.current = smoothedTiltRef.current === 0
          ? rawDeg
          : 0.25 * rawDeg + 0.75 * smoothedTiltRef.current;
        const deg = smoothedTiltRef.current;

        // 2. Limiares Duplos com Histerese (Schmitt Trigger)
        // Desbloqueia: Padrão <= 5.5° | Flexível <= 9.0°
        // Relock: Padrão > 8.5° | Flexível > 14.0°
        const unlockLimit = levelTolerance === 'standard' ? 5.5 : levelTolerance === 'flexible' ? 9.0 : 999;
        const relockLimit = levelTolerance === 'standard' ? 8.5 : levelTolerance === 'flexible' ? 14.0 : 999;

        const now = Date.now();
        const isStrictlyLeveled = deg <= unlockLimit;
        if (isStrictlyLeveled) {
          lastGravityLeveledTimeRef.current = now;
        }

        // 3. Janela de Sustentação (Hold Window): Uma vez alinhado, mantém o obturador liberado por 2.5s
        // mesmo que haja micro-trepidação, desde que não ultrapasse o limite de segurança (relockLimit)
        const isHoldingGrace = (now - lastGravityLeveledTimeRef.current) < LEVEL_HOLD_MS && deg <= relockLimit;
        const ok = levelTolerance === 'free' || isStrictlyLeveled || isHoldingGrace;

        // Só invoca setState se o estado booleano de bloqueio realmente mudou!
        if (ok !== isLeveledRef.current) {
          isLeveledRef.current = ok;
          setIsLeveled(ok);
        }

        // 4. Throttle para atualização do texto de graus na tela (a cada 350ms e só se o valor arredondado mudar)
        const rounded = Math.round(deg);
        if (now - lastTiltStateUpdateRef.current >= 350 && rounded !== lastReportedTiltRef.current) {
          lastReportedTiltRef.current = rounded;
          lastTiltStateUpdateRef.current = now;
          setTiltAngle(rounded);
        }
      } catch (e) {
        // Sensor transitório
      }
    }, 80);

    return () => clearInterval(levelInterval);
  }, [isFocused, levelTolerance, showReviewModal, showQuickSettingsModal]);

  // 3. Estilo animado da bolha de nível no centro da mira HUD
  const bubbleAnimatedStyle = useAnimatedStyle(() => {
    if (levelTolerance === 'optical') {
      return {
        transform: [
          { translateX: opticalBubbleX.value },
          { translateY: opticalBubbleY.value },
        ],
        backgroundColor: opticalIsAligned.value ? theme.colors.success : theme.colors.warning,
      };
    }

    if (levelTolerance === 'free') {
      return {
        transform: [{ translateX: 0 }, { translateY: 0 }],
        backgroundColor: '#3B82F6',
      };
    }

    const { x, y, z } = accelerometer.sensor.value;
    const maxDisplacement = 22;
    // Movimento suave da bolha física de nível gravitacional
    const tx = Math.max(-maxDisplacement, Math.min(maxDisplacement, -x * 4.0));
    const ty = Math.max(-maxDisplacement, Math.min(maxDisplacement, y * 4.0));

    const total = Math.sqrt(x * x + y * y + z * z) || 9.81;
    const horiz = Math.sqrt(x * x + y * y);
    const ratio = Math.min(1, horiz / total);
    const deg = (Math.asin(ratio) * 180) / Math.PI;
    const limit = levelTolerance === 'standard' ? 5.5 : 9.0;
    const ok = deg <= limit;

    return {
      transform: [
        { translateX: tx },
        { translateY: ty },
      ],
      backgroundColor: ok ? theme.colors.success : theme.colors.warning,
    };
  });

  // 4. Disparo Automático quando alinhado ortogonalmente e com marcador ArUco enquadrado (1600ms / 1.6s)
  useEffect(() => {
    if (shutterMode !== 'auto' || showReviewModal || showQuickSettingsModal) return;

    if (isShutterReady) {
      setShutterCountdown(2);
      const stepTimer = setTimeout(() => {
        setShutterCountdown(1);
      }, 800);

      autoCaptureTimerRef.current = setTimeout(() => {
        handleTriggerShutter();
        setShutterCountdown(null);
      }, 1600);

      return () => {
        clearTimeout(stepTimer);
        if (autoCaptureTimerRef.current) {
          clearTimeout(autoCaptureTimerRef.current);
        }
      };
    } else {
      if (autoCaptureTimerRef.current) {
        clearTimeout(autoCaptureTimerRef.current);
      }
      setShutterCountdown(null);
    }

    return () => {
      if (autoCaptureTimerRef.current) {
        clearTimeout(autoCaptureTimerRef.current);
      }
    };
  }, [isShutterReady, shutterMode, showReviewModal, showQuickSettingsModal]);

  const currentTask = tasks[currentTaskIndex];

  // Alterna o modo do obturador e salva no banco do ensaio
  const handleToggleShutterMode = (mode: 'auto' | 'manual') => {
    setShutterMode(mode);
    if (currentExperimentId) {
      try {
        db.runSync('UPDATE experiments SET shutter_mode = ? WHERE id = ?', mode, currentExperimentId);
      } catch (err) {
        console.error('Erro ao atualizar modo do obturador:', err);
      }
    }
  };

  // Disparo do obturador (manual ou automático)
  const handleTriggerShutter = async () => {
    // 1. Bloqueio estrito de ArUco: A foto NUNCA pode ser tirada sem ArUco enquadrado (a menos que modo livre esteja ativo)
    if (arucoRequirement === 'required' && !isArucoDetected) {
      Alert.alert(
        '📷 Captura Bloqueada',
        'Nenhum marcador ArUco foi reconhecido no visor.\n\nPosicione a câmera sobre a prancheta de campo de modo que pelo menos um marcador ArUco (#1, #2, #3 ou #4) esteja nítido e enquadrado para liberar a fotografia.'
      );
      return;
    }

    // 2. Bloqueio de Nível Ortogonal
    if (!isLevelOk) {
      Alert.alert(
        'Atenção ao Nível',
        `Aparelho inclinado em ${tiltAngle}°. Alinhe a bolha central (verde) a 90° ortogonal com a prancheta antes de fotografar.`
      );
      return;
    }

    try {
      // Garante pasta de capturas
      const capturesDir = `${FileSystem.documentDirectory}captures/`;
      const dirInfo = await FileSystem.getInfoAsync(capturesDir);
      if (!dirInfo.exists) {
        await FileSystem.makeDirectoryAsync(capturesDir, { intermediates: true });
      }

      const fileName = `${currentExperimentName}_P${activePlotInfo?.position}_${Date.now()}.jpg`;
      const fileUri = `${capturesDir}${fileName}`;

      if (photoOutput && hasPermission) {
        // Disparo real via câmera nativa
        const photoFile = await photoOutput.capturePhotoToFile(
          { flashMode: 'off', enableShutterSound: true },
          {}
        );

        const sourcePath = photoFile.filePath.startsWith('file://')
          ? photoFile.filePath
          : `file://${photoFile.filePath}`;

        await FileSystem.copyAsync({
          from: sourcePath,
          to: fileUri,
        });

        setCapturedPhotoUri(fileUri);
        setShowReviewModal(true);
      } else {
        // Fallback para imagem base64
        const base64Jpeg = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
        await FileSystem.writeAsStringAsync(fileUri, base64Jpeg, {
          encoding: FileSystem.EncodingType.Base64,
        });
        setCapturedPhotoUri(fileUri);
        setShowReviewModal(true);
      }
    } catch (err) {
      console.error('Erro na captura da foto:', err);
      // Fallback em caso de erro na câmera para não travar a coleta
      try {
        const capturesDir = `${FileSystem.documentDirectory}captures/`;
        const fileName = `${currentExperimentName}_P${activePlotInfo?.position}_${Date.now()}.jpg`;
        const fileUri = `${capturesDir}${fileName}`;
        const base64Jpeg = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
        await FileSystem.writeAsStringAsync(fileUri, base64Jpeg, {
          encoding: FileSystem.EncodingType.Base64,
        });
        setCapturedPhotoUri(fileUri);
        setShowReviewModal(true);
      } catch (fallbackErr) {
        Alert.alert('Erro', 'Não foi possível capturar a imagem.');
      }
    }
  };

  // Aprova a foto e salva diretamente na pasta definitiva de arquivos do ensaio
  const handleApprovePhoto = async () => {
    if (!activePlotInfo || !currentTask) return;

    try {
      const timestamp = new Date().toISOString();
      const primaryMarker = detectedMarkers[0];
      const metadata = JSON.stringify({
        leveled: isLeveled,
        tilt_angle: tiltAngle,
        shutter_mode: shutterMode,
        level_tolerance: levelTolerance,
        aruco_requirement: arucoRequirement,
        aruco_detected: isArucoDetected,
        aruco_count: detectedMarkers.length,
        aruco_ids: detectedMarkers.map((m) => m.id),
        optical_leveled: isOpticalLeveled,
        optical_tilt_degrees: primaryMarker?.opticalAlignment?.tiltDegrees ?? null,
        optical_score: primaryMarker?.opticalAlignment?.score ?? null,
        auto_capture_delay_ms: shutterMode === 'auto' ? 1600 : null,
      });

      // Salva imediatamente na pasta de arquivos organizada do ensaio
      let finalFilePath = capturedPhotoUri;
      if (capturedPhotoUri && currentExperimentId) {
        try {
          const saved = await saveApprovedPhotoToPackage({
            tempPhotoUri: capturedPhotoUri,
            experimentId: currentExperimentId,
            experimentName: currentExperimentName || 'Ensaio',
            plotInfo: activePlotInfo,
            task: currentTask,
            timestamp,
          });
          finalFilePath = saved.finalUri;
        } catch (saveErr) {
          console.warn('Erro ao salvar foto no pacote estruturado:', saveErr);
        }
      }

      db.runSync(
        `INSERT INTO captures (plot_id, file_path, timestamp, level_value, sublevel_value, leaf_surface, strata_path, strata_json, is_defoliated, metadata)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        activePlotInfo.id,
        finalFilePath,
        timestamp,
        currentTask.levelValue,
        currentTask.sublevelValue,
        currentTask.surfaceValue || null,
        currentTask.strataPath,
        JSON.stringify(currentTask.pathMap),
        metadata
      );

      // Sincroniza metadados do pacote em segundo plano sem travar a interface
      if (currentExperimentId) {
        syncExperimentPackageFiles(currentExperimentId).catch((syncErr) =>
          console.warn('Erro na sincronização em segundo plano do pacote:', syncErr)
        );
      }

      advanceTask();
    } catch (e) {
      console.error(e);
      Alert.alert('Erro', 'Falha ao salvar captura.');
    } finally {
      setShowReviewModal(false);
      setCapturedPhotoUri(null);
    }
  };

  // Descarta a foto para refazer e remove o arquivo temporário
  const handleDiscardPhoto = async () => {
    if (capturedPhotoUri) {
      try {
        await FileSystem.deleteAsync(capturedPhotoUri, { idempotent: true });
      } catch {}
    }
    setShowReviewModal(false);
    setCapturedPhotoUri(null);
  };

  // Registro de Desfolha / Material Ausente
  const handleRegisterDefoliation = () => {
    if (!activePlotInfo || !currentTask) return;

    Alert.alert(
      'Registrar Desfolha / Ausência',
      `Confirma que não há folha presente para: "${currentTask.strataPath || currentTask.label}"?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Confirmar Ausência',
          onPress: () => {
            const timestamp = new Date().toISOString();
            db.runSync(
              `INSERT INTO captures (plot_id, file_path, timestamp, level_value, sublevel_value, leaf_surface, strata_path, strata_json, is_defoliated, metadata)
               VALUES (?, null, ?, ?, ?, ?, ?, ?, 1, ?)`,
              activePlotInfo.id,
              timestamp,
              currentTask.levelValue,
              currentTask.sublevelValue,
              currentTask.surfaceValue || null,
              currentTask.strataPath,
              JSON.stringify(currentTask.pathMap),
              JSON.stringify({ defoliated: true, aruco_count: 0 })
            );

            if (currentExperimentId) {
              syncExperimentPackageFiles(currentExperimentId).catch(() => {});
            }

            advanceTask();
          },
        },
      ]
    );
  };

  // Avança para a próxima tarefa ou conclui a parcela
  const advanceTask = () => {
    if (!activePlotInfo) return;

    // Reseta temporariamente para a próxima amostra
    setIsArucoDetected(false);
    setDetectedMarkers([]);

    if (currentTaskIndex + 1 < tasks.length) {
      setCurrentTaskIndex((prev) => prev + 1);
      // Atualiza parcela para 'partial'
      db.runSync('UPDATE plots SET status = ? WHERE id = ?', 'partial', activePlotInfo.id);
    } else {
      // Conclui a parcela
      db.runSync('UPDATE plots SET status = ? WHERE id = ?', 'completed', activePlotInfo.id);
      Alert.alert(
        'Parcela Concluída! 🎉',
        `Todas as ${tasks.length} amostras da Parcela #${activePlotInfo.position} foram registradas.`,
        [{ text: 'Voltar ao Croqui', onPress: () => navigation.navigate('PlotGrid') }]
      );
    }
  };

  // Retorna para a amostra anterior para refazer
  const handleGoToPreviousTask = () => {
    if (currentTaskIndex <= 0) {
      Alert.alert('Aviso', 'Você já está na primeira amostra desta parcela.');
      return;
    }

    Alert.alert(
      'Refazer Amostra Anterior',
      'Deseja excluir o registro da amostra anterior e fotografá-la novamente?',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Excluir e Refazer',
          style: 'destructive',
          onPress: () => {
            try {
              // Deleta a última captura da parcela no banco e seu arquivo físico
              const lastCapture = db.getFirstSync<{ id: number; file_path: string | null }>(
                'SELECT id, file_path FROM captures WHERE plot_id = ? ORDER BY id DESC LIMIT 1',
                activePlotInfo?.id || 0
              );
              if (lastCapture) {
                if (lastCapture.file_path) {
                  try {
                    FileSystem.deleteAsync(lastCapture.file_path, { idempotent: true }).catch(() => {});
                  } catch {}
                }
                db.runSync('DELETE FROM captures WHERE id = ?', lastCapture.id);

                if (currentExperimentId) {
                  syncExperimentPackageFiles(currentExperimentId).catch(() => {});
                }
              }
              setCurrentTaskIndex((prev) => Math.max(0, prev - 1));
            } catch (err) {
              console.error(err);
            }
          },
        },
      ]
    );
  };

  if (!activePlotInfo) {
    return (
      <View style={styles.center}>
        <Text style={styles.textLight}>Nenhuma parcela selecionada.</Text>
        <TouchableOpacity style={styles.backBtnModal} onPress={() => navigation.goBack()}>
          <Text style={{ color: '#FFF' }}>Voltar</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* 1. Lente Real da Câmera Nativa */}
      {!hasPermission ? (
        <View style={[StyleSheet.absoluteFill, styles.permissionFallback]}>
          <Ionicons name="camera-outline" size={64} color={theme.colors.primary} />
          <Text style={styles.permissionTitle}>Permissão da Câmera Necessária</Text>
          <Text style={styles.permissionDesc}>
            Para registrar e enquadrar as folhas nas parcelas, autorize o acesso à câmera do seu dispositivo.
          </Text>
          <TouchableOpacity style={styles.permissionButton} onPress={requestPermission}>
            <Ionicons name="shield-checkmark" size={20} color="#FFF" style={{ marginRight: 8 }} />
            <Text style={styles.permissionButtonText}>Autorizar Câmera</Text>
          </TouchableOpacity>
        </View>
      ) : device != null ? (
        <Camera
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          device={device}
          outputs={outputs}
          implementationMode="compatible"
          isActive={isFocused && !showReviewModal}
        />
      ) : (
        <View style={[StyleSheet.absoluteFill, styles.permissionFallback]}>
          <ActivityIndicator size="large" color={theme.colors.primary} />
          <Text style={[styles.permissionDesc, { marginTop: 16 }]}>Inicializando sensor da câmera...</Text>
        </View>
      )}

      {/* 2. Visor HUD Sobreposto (Prancheta Virtual, ArUco e Giroscópio) */}
      <View style={[StyleSheet.absoluteFill, styles.cameraViewport]} pointerEvents="box-none">
        {/* Prancheta Virtual de Referência */}
        <View style={[styles.boardGuide, isArucoDetected && styles.boardGuideActive]} pointerEvents="none">
          {/* 4 Marcadores ArUco nos cantos como Guia de Enquadramento */}
          <View style={[styles.arucoMarker, styles.arucoTL, (isArucoDetected || detectedMarkers.some(m => m.id === 1 || m.id === 0)) && styles.arucoMarkerActive]}>
            <Text style={[styles.arucoMarkerLabel, isArucoDetected && styles.arucoMarkerLabelActive]}>#1</Text>
          </View>
          <View style={[styles.arucoMarker, styles.arucoTR, (isArucoDetected || detectedMarkers.some(m => m.id === 2 || m.id === 1)) && styles.arucoMarkerActive]}>
            <Text style={[styles.arucoMarkerLabel, isArucoDetected && styles.arucoMarkerLabelActive]}>#2</Text>
          </View>
          <View style={[styles.arucoMarker, styles.arucoBL, (isArucoDetected || detectedMarkers.some(m => m.id === 3 || m.id === 2)) && styles.arucoMarkerActive]}>
            <Text style={[styles.arucoMarkerLabel, isArucoDetected && styles.arucoMarkerLabelActive]}>#3</Text>
          </View>
          <View style={[styles.arucoMarker, styles.arucoBR, (isArucoDetected || detectedMarkers.some(m => m.id === 4 || m.id === 3)) && styles.arucoMarkerActive]}>
            <Text style={[styles.arucoMarkerLabel, isArucoDetected && styles.arucoMarkerLabelActive]}>#4</Text>
          </View>

          <Text style={[styles.boardWatermark, isArucoDetected && styles.boardWatermarkActive]}>
            {isArucoDetected ? '✓ ARUCO ENQUADRADO • ESCALA MÉTRICA ATIVA' : 'ÁREA DA PRANCHETA (FUNDO CONTRASTANTE)'}
          </Text>
          <Text style={[styles.boardSubWatermark, isArucoDetected && styles.boardSubWatermarkActive]}>
            {isArucoDetected ? 'Foto Liberada para Disparo' : 'Enquadre a folha e os marcadores ArUco nos cantos'}
          </Text>
        </View>

        {/* Nivelamento Central (Acelerômetro Físico ou Óptico pelo ArUco) */}
        <View style={styles.levelCrosshair} pointerEvents="none">
          <View style={styles.levelCircleOuter}>
            <Animated.View style={[styles.levelBubble, bubbleAnimatedStyle]} />
          </View>
          <Text style={styles.levelDegText}>
            {levelTolerance === 'optical'
              ? (detectedMarkers[0]?.opticalAlignment
                  ? `${detectedMarkers[0].opticalAlignment.tiltDegrees}°`
                  : 'ArUco')
              : levelTolerance === 'free'
              ? 'Livre'
              : `${tiltAngle}°`}
          </Text>
        </View>
      </View>

      {/* Overlay Superior */}
      <SafeAreaView style={styles.overlay}>
        <View style={styles.topHud}>
          <TouchableOpacity style={styles.iconCircleBtn} onPress={() => navigation.goBack()}>
            <Ionicons name="close" size={24} color="#FFF" />
          </TouchableOpacity>

          <View style={styles.plotBadgeHud}>
            <Text style={styles.plotHudText}>
              Parcela #{activePlotInfo.position} • Bloco {activePlotInfo.block_number} • T{activePlotInfo.treatment_number}
            </Text>
            <Text style={styles.treatHudName} numberOfLines={1}>
              {activePlotInfo.treatment_name}
            </Text>
          </View>

          {/* Ações Rápidas: Modo Digitação Visual, Voltar Amostra e Ajustes Rápidos */}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <TouchableOpacity
              style={[styles.iconCircleBtn, { backgroundColor: theme.colors.primary }]}
              onPress={() => navigation.navigate('VisualEvaluation')}
              accessibilityLabel="Digitar Severidade Manualmente"
            >
              <Ionicons name="create-outline" size={20} color="#FFF" />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.iconCircleBtn}
              onPress={handleGoToPreviousTask}
              accessibilityLabel="Refazer amostra anterior"
            >
              <Ionicons name="arrow-undo-outline" size={20} color="#FFF" />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.iconCircleBtn, showQuickSettingsModal && { backgroundColor: theme.colors.primary }]}
              onPress={() => setShowQuickSettingsModal(true)}
              accessibilityLabel="Ajustes rápidos de captura"
            >
              <Ionicons name="options-outline" size={20} color="#FFF" />
            </TouchableOpacity>
          </View>
        </View>

        {/* Banner de Estado do Marcador ArUco */}
        <View style={styles.arucoBannerWrapper}>
          <View
            style={[
              styles.arucoBanner,
              isArucoDetected ? styles.arucoBannerUnlocked : styles.arucoBannerLocked,
            ]}
          >
            <Ionicons
              name={isArucoDetected ? 'checkmark-circle' : 'lock-closed'}
              size={15}
              color={isArucoDetected ? '#10B981' : '#EF4444'}
              style={{ marginRight: 6 }}
            />
            <Text
              style={[
                styles.arucoBannerText,
                isArucoDetected ? styles.arucoBannerTextUnlocked : styles.arucoBannerTextLocked,
              ]}
            >
              {isArucoDetected
                ? `✓ FOTO LIBERADA • ARUCO #${lastDetectedId ?? 1} RECONHECIDO`
                : '🔒 FOTO BLOQUEADA • ENQUADRE O ARUCO DA PRANCHETA'}
            </Text>
          </View>
        </View>

        {/* Card da Tarefa Atual (Guia Passo a Passo) */}
        <View style={styles.currentTaskCard}>
          <View style={styles.taskHeaderRow}>
            <Text style={styles.taskStepLabel}>
              Amostra {currentTaskIndex + 1} de {tasks.length}
            </Text>

            {/* Toque rápido para alternar modo do obturador */}
            <TouchableOpacity
              style={[
                styles.shutterModeBadge,
                shutterMode === 'auto' ? styles.badgeAuto : styles.badgeManual,
              ]}
              onPress={() => handleToggleShutterMode(shutterMode === 'auto' ? 'manual' : 'auto')}
            >
              <Ionicons
                name={shutterMode === 'auto' ? 'flash-outline' : 'finger-print-outline'}
                size={14}
                color="#FFF"
                style={{ marginRight: 4 }}
              />
              <Text style={styles.shutterModeText}>
                {shutterMode === 'auto' ? 'Auto ⚡' : 'Manual 👆'}
              </Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.taskTargetName}>{currentTask?.strataPath || currentTask?.label || 'Carregando amostra...'}</Text>

          <View style={styles.statusIndicatorsRow}>
            {/* Toque rápido para alternar sensibilidade do nível:
                Óptico ArUco (Campo In Situ) -> Padrão (±3°) -> Flexível (±6°) -> Livre */}
            <TouchableOpacity
              style={styles.statusPill}
              activeOpacity={0.7}
              onPress={() => {
                setLevelTolerance((prev) => {
                  if (prev === 'optical') return 'standard';
                  if (prev === 'standard') return 'flexible';
                  if (prev === 'flexible') return 'free';
                  return 'optical';
                });
              }}
            >
              <View
                style={[
                  styles.statusPillDot,
                  {
                    backgroundColor:
                      levelTolerance === 'free'
                        ? '#3B82F6'
                        : levelTolerance === 'optical'
                        ? isOpticalLeveled
                          ? theme.colors.success
                          : isArucoDetected
                          ? theme.colors.warning
                          : '#94A3B8'
                        : isLeveled
                        ? theme.colors.success
                        : theme.colors.warning,
                  },
                ]}
              />
              <Text style={styles.statusPillText}>
                {levelTolerance === 'optical'
                  ? isArucoDetected && detectedMarkersRef.current[0]?.opticalAlignment
                    ? isOpticalLeveled
                      ? `🎯 Óptico OK (${detectedMarkersRef.current[0].opticalAlignment.score}%) • ${detectedMarkersRef.current[0].opticalAlignment.tiltDegrees}°`
                      : `🎯 Óptico Inclinado (${detectedMarkersRef.current[0].opticalAlignment.tiltDegrees}°)`
                    : '🎯 Óptico: Enquadre ArUco'
                  : levelTolerance === 'free'
                  ? '🍃 Campo In Situ (Livre)'
                  : levelTolerance === 'flexible'
                  ? isLeveled
                    ? `🍃 Flexível OK (${tiltAngle}°)`
                    : `🍃 Inclinado (${tiltAngle}°) [±9°]`
                  : isLeveled
                  ? `📐 Padrão OK (${tiltAngle}°)`
                  : `📐 Inclinado (${tiltAngle}°) [±5.5°]`}
              </Text>
            </TouchableOpacity>

            <View style={styles.statusPill}>
              <View
                style={[
                  styles.statusPillDot,
                  { backgroundColor: isArucoDetected ? theme.colors.success : '#EF4444' },
                ]}
              />
              <Text style={styles.statusPillText}>
                {isArucoDetected
                  ? `✓ ArUco OK (ID #${lastDetectedId ?? 1})`
                  : 'ArUco Ausente'}
              </Text>
            </View>
          </View>
        </View>

        {/* Overlay Inferior (Ações e Obturador) */}
        <View style={styles.bottomHud}>
          {/* Botão de Registro de Desfolha */}
          <TouchableOpacity
            style={styles.defoliationButton}
            onPress={handleRegisterDefoliation}
          >
            <Ionicons name="leaf-outline" size={18} color="#FFF" />
            <Text style={styles.defoliationButtonText}>Registrar Desfolha</Text>
          </TouchableOpacity>

          {/* Botão Obturador */}
          <View style={styles.shutterContainer}>
            <TouchableOpacity
              style={[
                styles.shutterOuter,
                !isShutterReady && styles.shutterDisabled,
                isShutterReady && styles.shutterReady,
              ]}
              onPress={handleTriggerShutter}
              activeOpacity={isShutterReady ? 0.7 : 0.9}
            >
              <View style={[styles.shutterInner, isShutterReady && styles.shutterInnerReady]}>
                {shutterCountdown !== null ? (
                  <Text style={styles.countdownText}>{shutterCountdown}</Text>
                ) : isShutterReady ? (
                  <Ionicons name="camera" size={28} color={theme.colors.primary} />
                ) : (
                  <Ionicons name="lock-closed" size={22} color="#DC2626" />
                )}
              </View>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>

      {/* Modal / Menu Suspenso de Ajustes Rápidos Durante a Coleta */}
      <Modal visible={showQuickSettingsModal} transparent animationType="fade">
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setShowQuickSettingsModal(false)}
        >
          <View style={styles.quickSettingsCard} onStartShouldSetResponder={() => true}>
            <View style={styles.quickSettingsHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Ionicons name="options" size={22} color={theme.colors.primary} style={{ marginRight: 8 }} />
                <Text style={styles.quickSettingsTitle}>Ajustes Rápidos de Campo</Text>
              </View>
              <TouchableOpacity onPress={() => setShowQuickSettingsModal(false)}>
                <Ionicons name="close" size={24} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {/* Modo de Disparo do Obturador */}
            <View style={styles.settingSection}>
              <Text style={styles.settingLabel}>Modo de Disparo do Obturador</Text>
              <View style={styles.segmentedRow}>
                <TouchableOpacity
                  style={[
                    styles.segmentBtn,
                    shutterMode === 'auto' && styles.segmentBtnActive,
                  ]}
                  onPress={() => handleToggleShutterMode('auto')}
                >
                  <Ionicons
                    name="flash"
                    size={18}
                    color={shutterMode === 'auto' ? '#FFF' : theme.colors.textSecondary}
                    style={{ marginRight: 6 }}
                  />
                  <Text
                    style={[
                      styles.segmentBtnText,
                      shutterMode === 'auto' && styles.segmentBtnTextActive,
                    ]}
                  >
                    Automático
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.segmentBtn,
                    shutterMode === 'manual' && styles.segmentBtnActive,
                  ]}
                  onPress={() => handleToggleShutterMode('manual')}
                >
                  <Ionicons
                    name="finger-print"
                    size={18}
                    color={shutterMode === 'manual' ? '#FFF' : theme.colors.textSecondary}
                    style={{ marginRight: 6 }}
                  />
                  <Text
                    style={[
                      styles.segmentBtnText,
                      shutterMode === 'manual' && styles.segmentBtnTextActive,
                    ]}
                  >
                    Manual
                  </Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.settingHelp}>
                {shutterMode === 'auto'
                  ? '⚡ O obturador dispara automaticamente após 1.2s de estabilidade ortogonal e marcador ArUco visível.'
                  : '👆 O avaliador toca no botão obturador no momento desejado para registrar a imagem.'}
              </Text>
            </View>

            {/* Sensibilidade do Nivelador */}
            <View style={styles.settingSection}>
              <Text style={styles.settingLabel}>Modo de Nível e Alinhamento</Text>
              <View style={[styles.segmentedRow, { flexWrap: 'wrap' }]}>
                <TouchableOpacity
                  style={[
                    styles.segmentBtn,
                    { minWidth: '47%' },
                    levelTolerance === 'optical' && styles.segmentBtnActive,
                  ]}
                  onPress={() => setLevelTolerance('optical')}
                >
                  <Text
                    style={[
                      styles.segmentBtnText,
                      levelTolerance === 'optical' && styles.segmentBtnTextActive,
                    ]}
                  >
                    🎯 Óptico ArUco
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.segmentBtn,
                    { minWidth: '47%' },
                    levelTolerance === 'standard' && styles.segmentBtnActive,
                  ]}
                  onPress={() => setLevelTolerance('standard')}
                >
                  <Text
                    style={[
                      styles.segmentBtnText,
                      levelTolerance === 'standard' && styles.segmentBtnTextActive,
                    ]}
                  >
                    Padrão (±5.5°)
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.segmentBtn,
                    { minWidth: '47%' },
                    levelTolerance === 'flexible' && styles.segmentBtnActive,
                  ]}
                  onPress={() => setLevelTolerance('flexible')}
                >
                  <Text
                    style={[
                      styles.segmentBtnText,
                      levelTolerance === 'flexible' && styles.segmentBtnTextActive,
                    ]}
                  >
                    Flexível (±9°)
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.segmentBtn,
                    { minWidth: '47%' },
                    levelTolerance === 'free' && styles.segmentBtnActive,
                  ]}
                  onPress={() => setLevelTolerance('free')}
                >
                  <Text
                    style={[
                      styles.segmentBtnText,
                      levelTolerance === 'free' && styles.segmentBtnTextActive,
                    ]}
                  >
                    🍃 Livre
                  </Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.settingHelp}>
                {levelTolerance === 'optical' && '🎯 Nível Óptico pelo ArUco: Mede a ortogonalidade direta entre a câmera e a folha pela geometria do marcador. Com carência de 2.5s após alinhado, ideal para plantas in situ no campo.'}
                {levelTolerance === 'standard' && '📐 Padrão Gravidade (±5.5°): Alinhamento estável em relação ao horizonte do solo com sustentação de 2.5s após alinhado.'}
                {levelTolerance === 'flexible' && '🍃 Flexível Gravidade (±9°): Alinhamento suave com tolerância ampliada e histerese para vento e manuseio no campo.'}
                {levelTolerance === 'free' && '🔓 Livre: Permite capturar em qualquer inclinação sem bloqueio do obturador (mantém validação do ArUco).'}
              </Text>
            </View>

            {/* Validação de Marcador ArUco */}
            <View style={styles.settingSection}>
              <Text style={styles.settingLabel}>Validação de Marcador ArUco</Text>
              <View style={styles.segmentedRow}>
                <TouchableOpacity
                  style={[
                    styles.segmentBtn,
                    arucoRequirement === 'required' && styles.segmentBtnActive,
                  ]}
                  onPress={() => setArucoRequirement('required')}
                >
                  <Ionicons
                    name="scan"
                    size={16}
                    color={arucoRequirement === 'required' ? '#FFF' : theme.colors.textSecondary}
                    style={{ marginRight: 6 }}
                  />
                  <Text
                    style={[
                      styles.segmentBtnText,
                      arucoRequirement === 'required' && styles.segmentBtnTextActive,
                    ]}
                  >
                    Obrigatório
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.segmentBtn,
                    arucoRequirement === 'free' && styles.segmentBtnActive,
                  ]}
                  onPress={() => setArucoRequirement('free')}
                >
                  <Ionicons
                    name="lock-open-outline"
                    size={16}
                    color={arucoRequirement === 'free' ? '#FFF' : theme.colors.textSecondary}
                    style={{ marginRight: 6 }}
                  />
                  <Text
                    style={[
                      styles.segmentBtnText,
                      arucoRequirement === 'free' && styles.segmentBtnTextActive,
                    ]}
                  >
                    Livre / Opcional
                  </Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.settingHelp}>
                {arucoRequirement === 'required'
                  ? '🔒 Obrigatório: O obturador só é liberado quando pelo menos 1 marcador ArUco estiver enquadrado, garantindo calibração métrica científica.'
                  : '🔓 Livre: Permite capturar fotos mesmo sem a prancheta ArUco em situações emergenciais no campo.'}
              </Text>
            </View>

            {/* Critério ArUco */}
            <View style={styles.settingInfoBox}>
              <Ionicons name="information-circle-outline" size={20} color={theme.colors.primary} style={{ marginRight: 8 }} />
              <Text style={styles.settingInfoText}>
                <Text style={{ fontWeight: 'bold' }}>Regra de Campo:</Text> O guia ArUco na tela serve para enquadramento da prancheta física. Pelo menos 1 marcador ArUco visível e nítido na foto permite a escala métrica automática no laboratório.
              </Text>
            </View>

            {/* Acesso ao Gabarito e Manual */}
            <TouchableOpacity
              style={styles.templateManualBtn}
              onPress={() => {
                setShowQuickSettingsModal(false);
                navigation.navigate('TemplateManual');
              }}
            >
              <Ionicons name="shapes-outline" size={18} color={theme.colors.primary} style={{ marginRight: 8 }} />
              <Text style={styles.templateManualBtnText}>Ver Gabarito da Prancha & Manual</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.closeQuickSettingsBtn}
              onPress={() => setShowQuickSettingsModal(false)}
            >
              <Text style={styles.closeQuickSettingsBtnText}>Confirmar e Continuar</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Modal Obrigatório de Confirmação de Qualidade */}
      <Modal
        visible={showReviewModal}
        transparent
        animationType="slide"
        onRequestClose={() => {
          setShowReviewModal(false);
          navigation.goBack();
        }}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.reviewCard}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ width: 24 }} />
              <Text style={styles.reviewTitle}>Confirmação de Qualidade</Text>
              <TouchableOpacity
                style={{ padding: 10 }}
                hitSlop={{ top: 15, bottom: 15, left: 15, right: 15 }}
                onPress={() => {
                  setShowReviewModal(false);
                  setTimeout(() => navigation.goBack(), 100);
                }}
              >
                <Ionicons name="close" size={24} color={theme.colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.reviewSubtitle}>
              {activePlotInfo.treatment_name} • {currentTask?.strataPath || currentTask?.label}
            </Text>

            {/* Imagem Capturada / Preview Ampliado */}
            <View style={styles.previewBox}>
              {capturedPhotoUri ? (
                <Image
                  source={{ uri: capturedPhotoUri }}
                  style={styles.previewRealImage}
                  resizeMode="contain"
                />
              ) : (
                <Ionicons name="image-outline" size={80} color="#94A3B8" />
              )}

              {/* Botão Flutuante de Inspeção em Tela Cheia */}
              {capturedPhotoUri && (
                <TouchableOpacity
                  style={styles.fullscreenBtnOverlay}
                  activeOpacity={0.8}
                  onPress={() => setIsFullscreenPreview(true)}
                >
                  <Ionicons name="scan-outline" size={16} color="#FFF" />
                  <Text style={styles.fullscreenBtnText}>Tela Cheia</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Badges de Qualidade e Telemetria */}
            <View style={styles.previewBottomBar}>
              <View style={styles.reviewQualityBadge}>
                <Ionicons name="checkmark-done-circle" size={16} color="#059669" style={{ marginRight: 4 }} />
                <Text style={styles.reviewQualityBadgeText}>
                  Inclinação: {tiltAngle}° ({isLeveled ? 'Ortogonal OK' : 'Manual'})
                </Text>
              </View>

              <View style={styles.reviewQualityBadgeOpt}>
                <Ionicons name="qr-code-outline" size={16} color="#2563EB" style={{ marginRight: 4 }} />
                <Text style={styles.reviewQualityBadgeOptText}>
                  ArUco: {isArucoDetected ? `OK (#${lastDetectedId ?? 1})` : 'Dispensado'}
                  {detectedMarkers[0]?.opticalAlignment ? ` • Óptico ${detectedMarkers[0].opticalAlignment.score}%` : ''}
                </Text>
              </View>
            </View>

            <Text style={styles.previewCaptionText}>
              Verifique a nitidez dos bordos, contraste com a prancheta e ausência de reflexos ou sombras.
            </Text>

            {/* Botões de Ação */}
            <View style={styles.reviewActions}>
              <TouchableOpacity style={styles.discardButton} onPress={handleDiscardPhoto}>
                <Ionicons name="trash-outline" size={20} color="#DC2626" />
                <Text style={styles.discardButtonText}>Descartar e Refazer</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.approveButton} onPress={handleApprovePhoto}>
                <Ionicons name="checkmark-circle" size={20} color="#FFF" />
                <Text style={styles.approveButtonText}>Aprovar e Avançar</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={styles.exitModalLink}
              onPress={() => {
                setShowReviewModal(false);
                setTimeout(() => navigation.goBack(), 100);
              }}
            >
              <Ionicons name="grid-outline" size={16} color={theme.colors.textSecondary} style={{ marginRight: 6 }} />
              <Text style={styles.exitModalLinkText}>Salvar Parcial e Voltar ao Croqui</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Modal de Zoom em Tela Cheia para Inspeção Detalhada */}
      <Modal
        visible={isFullscreenPreview}
        transparent={false}
        animationType="fade"
        onRequestClose={() => setIsFullscreenPreview(false)}
      >
        <SafeAreaView style={styles.fullscreenModalContainer}>
          <View style={styles.fullscreenHeader}>
            <TouchableOpacity
              style={styles.fullscreenBackBtn}
              onPress={() => setIsFullscreenPreview(false)}
            >
              <Ionicons name="arrow-back" size={24} color="#FFF" />
              <Text style={styles.fullscreenBackText}>Voltar</Text>
            </TouchableOpacity>
            <Text style={styles.fullscreenTitle}>Inspeção em Tela Cheia</Text>
            <TouchableOpacity
              style={{ padding: 6 }}
              onPress={() => setIsFullscreenPreview(false)}
            >
              <Ionicons name="close" size={24} color="#FFF" />
            </TouchableOpacity>
          </View>
          <View style={styles.fullscreenImageWrapper}>
            {capturedPhotoUri && (
              <Image
                source={{ uri: capturedPhotoUri }}
                style={styles.fullscreenImage}
                resizeMode="contain"
              />
            )}
          </View>
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F172A',
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#0F172A',
  },
  textLight: {
    color: '#FFF',
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 16,
  },
  backBtnModal: {
    marginTop: 16,
    paddingHorizontal: 20,
    paddingVertical: 10,
    backgroundColor: theme.colors.primary,
    borderRadius: theme.borderRadius.input,
  },
  cameraViewport: {
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'transparent',
  },
  permissionFallback: {
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#0F172A',
    padding: theme.spacing.xl,
  },
  permissionTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 18,
    color: '#FFF',
    marginTop: 16,
    marginBottom: 8,
    textAlign: 'center',
  },
  permissionDesc: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 14,
    color: '#94A3B8',
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 20,
  },
  permissionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: theme.borderRadius.input,
  },
  permissionButtonText: {
    color: '#FFF',
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 14,
    fontWeight: 'bold',
  },
  previewRealImage: {
    width: '100%',
    height: '100%',
    backgroundColor: '#000',
  },
  boardGuide: {
    width: '84%',
    height: '60%',
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.4)',
    borderRadius: 8,
    borderStyle: 'dashed',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  boardGuideActive: {
    borderColor: theme.colors.success,
    borderStyle: 'solid',
    backgroundColor: 'rgba(16, 185, 129, 0.05)',
  },
  arucoMarker: {
    width: 44,
    height: 44,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    position: 'absolute',
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.85)',
    borderRadius: 4,
    borderStyle: 'dashed',
    justifyContent: 'center',
    alignItems: 'center',
  },
  arucoMarkerActive: {
    borderColor: theme.colors.success,
    borderStyle: 'solid',
    backgroundColor: 'rgba(16, 185, 129, 0.45)',
  },
  arucoMarkerLabel: {
    color: '#FFF',
    fontSize: 9,
    fontWeight: 'bold',
  },
  arucoMarkerLabelActive: {
    color: '#FFF',
    fontWeight: '900',
  },
  arucoTL: { top: 6, left: 6 },
  arucoTR: { top: 6, right: 6 },
  arucoBL: { bottom: 6, left: 6 },
  arucoBR: { bottom: 6, right: 6 },
  boardWatermark: {
    color: 'rgba(255, 255, 255, 0.35)',
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 11,
    letterSpacing: 1.5,
  },
  boardWatermarkActive: {
    color: theme.colors.success,
    fontWeight: 'bold',
  },
  boardSubWatermark: {
    color: 'rgba(255, 255, 255, 0.75)',
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    marginTop: 6,
    fontWeight: '600',
  },
  boardSubWatermarkActive: {
    color: '#FFF',
  },
  levelCrosshair: {
    position: 'absolute',
    justifyContent: 'center',
    alignItems: 'center',
  },
  levelCircleOuter: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.25)',
  },
  levelBubble: {
    width: 22,
    height: 22,
    borderRadius: 11,
  },
  levelDegText: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 10,
    color: 'rgba(255, 255, 255, 0.9)',
    marginTop: 4,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 8,
  },
  overlay: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.md,
  },
  topHud: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: theme.spacing.sm,
  },
  iconCircleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  plotBadgeHud: {
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 6,
    borderRadius: theme.borderRadius.full,
    alignItems: 'center',
    maxWidth: '65%',
  },
  plotHudText: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 12,
    color: '#FFF',
  },
  treatHudName: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: '#94A3B8',
  },
  currentTaskCard: {
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    borderRadius: theme.borderRadius.card,
    padding: theme.spacing.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  taskHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  taskStepLabel: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 12,
    color: '#94A3B8',
  },
  shutterModeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: theme.borderRadius.full,
  },
  badgeAuto: {
    backgroundColor: theme.colors.primary,
  },
  badgeManual: {
    backgroundColor: '#475569',
  },
  shutterModeText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    fontWeight: 'bold',
    color: '#FFF',
  },
  taskTargetName: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 18,
    color: '#FFF',
    marginBottom: 10,
  },
  statusIndicatorsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: theme.borderRadius.full,
  },
  statusPillDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  statusPillText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: '#FFF',
  },
  bottomHud: {
    alignItems: 'center',
    marginBottom: theme.spacing.lg,
  },
  defoliationButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#B45309',
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: theme.borderRadius.full,
    marginBottom: theme.spacing.md,
  },
  defoliationButtonText: {
    color: '#FFF',
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    fontWeight: 'bold',
    marginLeft: 6,
  },
  shutterContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  arucoBannerWrapper: {
    alignItems: 'center',
    marginVertical: 4,
  },
  arucoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: theme.borderRadius.full,
    borderWidth: 1.5,
  },
  arucoBannerLocked: {
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    borderColor: '#EF4444',
  },
  arucoBannerUnlocked: {
    backgroundColor: 'rgba(6, 78, 59, 0.92)',
    borderColor: '#10B981',
  },
  arucoBannerText: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 11,
    letterSpacing: 0.5,
  },
  arucoBannerTextLocked: {
    color: '#F87171',
    fontWeight: 'bold',
  },
  arucoBannerTextUnlocked: {
    color: '#6EE7B7',
    fontWeight: 'bold',
  },
  shutterOuter: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 4,
    borderColor: '#FFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  shutterDisabled: {
    opacity: 0.9,
    borderColor: '#EF4444',
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
  },
  shutterReady: {
    opacity: 1,
    borderColor: theme.colors.success,
    backgroundColor: 'rgba(16, 185, 129, 0.25)',
  },
  shutterInner: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#FFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  shutterInnerReady: {
    backgroundColor: '#FFFFFF',
  },
  countdownText: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 24,
    color: theme.colors.primary,
    fontWeight: 'bold',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: isTablet ? theme.spacing.md : theme.spacing.sm,
  },
  reviewCard: {
    width: isTablet ? '94%' : '98%',
    maxWidth: 960,
    maxHeight: '96%',
    backgroundColor: '#FFF',
    borderRadius: 16,
    paddingHorizontal: isTablet ? theme.spacing.lg : theme.spacing.md,
    paddingTop: theme.spacing.md,
    paddingBottom: theme.spacing.md,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: 16,
    elevation: 12,
  },
  reviewTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: isTablet ? 18 : 16,
    color: theme.colors.textPrimary,
    textAlign: 'center',
    fontWeight: 'bold',
  },
  reviewSubtitle: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: isTablet ? 13 : 12,
    color: theme.colors.textSecondary,
    textAlign: 'center',
    marginTop: 2,
    marginBottom: 10,
  },
  previewBox: {
    backgroundColor: '#090D16',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    overflow: 'hidden',
    marginBottom: 10,
    width: '100%',
    height: isTablet ? Math.min(SCREEN_HEIGHT * 0.62, 720) : Math.min(SCREEN_HEIGHT * 0.48, 420),
  },
  fullscreenBtnOverlay: {
    position: 'absolute',
    top: 12,
    right: 12,
    backgroundColor: 'rgba(0, 0, 0, 0.70)',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.3)',
    zIndex: 10,
  },
  fullscreenBtnText: {
    color: '#FFF',
    fontSize: 12,
    fontFamily: theme.typography.fontFamily.body,
    fontWeight: '600',
    marginLeft: 6,
  },
  previewBottomBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    flexWrap: 'wrap',
    gap: 6,
  },
  reviewQualityBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  reviewQualityBadgeText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: '#065F46',
    fontWeight: 'bold',
  },
  reviewQualityBadgeOpt: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  reviewQualityBadgeOptText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: '#1E40AF',
    fontWeight: 'bold',
  },
  previewCaptionText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: theme.colors.textSecondary,
    marginBottom: 10,
    textAlign: 'center',
  },
  fullscreenModalContainer: {
    flex: 1,
    backgroundColor: '#000',
  },
  fullscreenHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#0F172A',
  },
  fullscreenBackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 6,
  },
  fullscreenBackText: {
    color: '#FFF',
    fontSize: 14,
    marginLeft: 6,
    fontFamily: theme.typography.fontFamily.body,
    fontWeight: '600',
  },
  fullscreenTitle: {
    color: '#FFF',
    fontSize: 15,
    fontFamily: theme.typography.fontFamily.heading,
    fontWeight: 'bold',
  },
  fullscreenImageWrapper: {
    flex: 1,
    backgroundColor: '#000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullscreenImage: {
    width: '100%',
    height: '100%',
  },
  reviewActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  discardButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: theme.borderRadius.input,
    backgroundColor: '#FEE2E2',
    marginRight: 8,
  },
  discardButtonText: {
    color: '#DC2626',
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    fontWeight: 'bold',
    marginLeft: 4,
  },
  approveButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: theme.borderRadius.input,
    backgroundColor: theme.colors.success,
    marginLeft: 8,
  },
  approveButtonText: {
    color: '#FFF',
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    fontWeight: 'bold',
    marginLeft: 4,
  },
  exitModalLink: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
    paddingVertical: 8,
  },
  exitModalLinkText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    color: theme.colors.textSecondary,
    fontWeight: '600',
  },

  // Estilos do Modal de Ajustes Rápidos
  quickSettingsCard: {
    width: '100%',
    backgroundColor: '#FFF',
    borderRadius: theme.borderRadius.card,
    padding: theme.spacing.lg,
  },
  quickSettingsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    paddingBottom: theme.spacing.sm,
  },
  quickSettingsTitle: {
    fontFamily: theme.typography.fontFamily.heading,
    fontSize: 16,
    color: theme.colors.textPrimary,
  },
  settingSection: {
    marginBottom: theme.spacing.md,
  },
  settingLabel: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    fontWeight: 'bold',
    color: theme.colors.textPrimary,
    marginBottom: 8,
  },
  segmentedRow: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: theme.borderRadius.input,
    padding: 4,
    gap: 6,
  },
  segmentBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 8,
  },
  segmentBtnActive: {
    backgroundColor: theme.colors.primary,
  },
  segmentBtnText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 12,
    fontWeight: 'bold',
    color: theme.colors.textSecondary,
  },
  segmentBtnTextActive: {
    color: '#FFF',
  },
  settingHelp: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: theme.colors.textSecondary,
    marginTop: 6,
    lineHeight: 15,
  },
  settingInfoBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#EFF6FF',
    padding: theme.spacing.sm,
    borderRadius: theme.borderRadius.input,
    marginBottom: theme.spacing.md,
  },
  settingInfoText: {
    flex: 1,
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 11,
    color: '#1E40AF',
    lineHeight: 16,
  },
  closeQuickSettingsBtn: {
    backgroundColor: theme.colors.primary,
    paddingVertical: 12,
    borderRadius: theme.borderRadius.input,
    alignItems: 'center',
    marginTop: 4,
  },
  closeQuickSettingsBtnText: {
    color: '#FFF',
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 14,
    fontWeight: 'bold',
  },
  templateManualBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: theme.borderRadius.input,
    borderWidth: 1.5,
    borderColor: theme.colors.primary,
    backgroundColor: '#F0FDF4',
    marginBottom: 8,
  },
  templateManualBtnText: {
    fontFamily: theme.typography.fontFamily.body,
    fontSize: 13,
    fontWeight: 'bold',
    color: theme.colors.primary,
  },
});
