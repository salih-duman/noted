import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions, type CameraType } from 'expo-camera';
import { File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useRef, useState } from 'react';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Alert,
  Animated,
  FlatList,
  type GestureResponderEvent,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';

type Note = {
  id: string;
  title: string;
  body: string;
  bodyAfterPhoto?: string;
  photoUri?: string;
  blocks?: NoteBlock[];
  createdAt: string;
  updatedAt: string;
};

type TextBlock = {
  id: string;
  type: 'text';
  text: string;
};

type PhotoBlock = {
  id: string;
  type: 'photo';
  uri: string;
};

type NoteBlock = TextBlock | PhotoBlock;
type EditorMode = 'new' | 'edit' | null;

const STORAGE_KEY = '@noted-notes';
const LEGACY_STORAGE_KEY = '@rn-ogreniyorum-notes';

const createTextBlock = (text = ''): TextBlock => ({
  id: `text-${Date.now()}-${Math.random()}`,
  type: 'text',
  text,
});

const createPhotoBlock = (uri: string): PhotoBlock => ({
  id: `photo-${Date.now()}-${Math.random()}`,
  type: 'photo',
  uri,
});

const getNoteBlocks = (note: Note): NoteBlock[] => {
  if (note.blocks?.length) {
    return note.blocks;
  }

  const blocks: NoteBlock[] = [];

  if (note.body) {
    blocks.push(createTextBlock(note.body));
  }

  if (note.photoUri) {
    blocks.push(createPhotoBlock(note.photoUri));
  }

  if (note.bodyAfterPhoto) {
    blocks.push(createTextBlock(note.bodyAfterPhoto));
  }

  return blocks.length ? blocks : [createTextBlock()];
};

const ensureEditableBlocks = (noteBlocks: NoteBlock[]) => {
  if (!noteBlocks.length) {
    return [createTextBlock()];
  }

  return noteBlocks[noteBlocks.length - 1].type === 'text'
    ? noteBlocks
    : [...noteBlocks, createTextBlock()];
};

const getTextContentFromBlocks = (noteBlocks: NoteBlock[]) =>
  noteBlocks
    .filter((block): block is TextBlock => block.type === 'text')
    .map((block) => block.text.trim())
    .filter((text) => text.length > 0);

const getDisplayTitleAndPreview = (note: Note) => {
  const normalizedTitle = note.title.trim();
  const textParts = getTextContentFromBlocks(getNoteBlocks(note));

  if (normalizedTitle) {
    return {
      preview: textParts.join(' '),
      title: normalizedTitle,
    };
  }

  if (textParts.length === 0) {
    return {
      preview: '',
      title: 'Yeni Not',
    };
  }

  const [firstText, ...restTexts] = textParts;
  const [firstLine, ...remainingLines] = firstText
    .split('\n')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  const titleFromText = firstLine ?? 'Yeni Not';
  const previewParts = [...remainingLines, ...restTexts];

  return {
    preview: previewParts.join(' '),
    title: titleFromText,
  };
};

type NoteListItemProps = {
  date: string;
  firstPhotoUri?: string;
  note: Note;
  onDelete: (id: string) => void;
  onEdit: (note: Note) => void;
  preview: string;
};

const SWIPE_ACTION_WIDTH = 96;

function NoteListItem({ date, firstPhotoUri, note, onDelete, onEdit, preview }: NoteListItemProps) {
  const translateX = useRef(new Animated.Value(0)).current;
  const openOffset = useRef(0);
  const displayTitle = getDisplayTitleAndPreview(note).title;

  const animateRow = (toValue: number) => {
    Animated.spring(translateX, {
      damping: 18,
      stiffness: 180,
      toValue,
      useNativeDriver: true,
    }).start(() => {
      openOffset.current = toValue;
    });
  };

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) =>
        Math.abs(gesture.dx) > 8 && Math.abs(gesture.dy) < 14,
      onPanResponderMove: (_, gesture) => {
        const nextOffset = Math.max(
          0,
          Math.min(SWIPE_ACTION_WIDTH, openOffset.current + gesture.dx),
        );

        translateX.setValue(nextOffset);
      },
      onPanResponderRelease: (_, gesture) => {
        const nextOffset = openOffset.current + gesture.dx;
        animateRow(nextOffset > SWIPE_ACTION_WIDTH / 2 ? SWIPE_ACTION_WIDTH : 0);
      },
      onPanResponderTerminate: () => {
        animateRow(0);
      },
    }),
  ).current;

  const closeRow = () => animateRow(0);

  return (
    <View style={styles.swipeRow}>
      <View style={styles.swipeActions}>
        <Pressable
          accessibilityLabel="Notu düzenle"
          onPress={() => {
            closeRow();
            onEdit(note);
          }}
          style={[styles.swipeActionButton, styles.swipeEditButton]}
        >
          <Ionicons color="#FFFFFF" name="create-outline" size={20} />
        </Pressable>
        <Pressable
          accessibilityLabel="Notu sil"
          onPress={() => {
            closeRow();
            onDelete(note.id);
          }}
          style={[styles.swipeActionButton, styles.swipeDeleteButton]}
        >
          <Ionicons color="#FFFFFF" name="trash-outline" size={20} />
        </Pressable>
      </View>

      <Animated.View
        style={[styles.swipeForeground, { transform: [{ translateX }] }]}
        {...panResponder.panHandlers}
      >
        <Pressable
          onPress={() => {
            if (openOffset.current > 0) {
              closeRow();
              return;
            }

            onEdit(note);
          }}
          style={styles.noteCard}
        >
          <View style={styles.noteContent}>
            <Text numberOfLines={1} style={styles.noteTitle}>
              {displayTitle}
            </Text>

            <View style={styles.noteMeta}>
              <Text style={styles.noteDate}>{date}</Text>
              {preview ? (
                <>
                  <Text style={styles.noteMetaSeparator}>•</Text>
                  <Text numberOfLines={1} style={styles.noteBodyCompact}>
                    {preview}
                  </Text>
                </>
              ) : null}
            </View>
          </View>

          {firstPhotoUri ? <Image source={{ uri: firstPhotoUri }} style={styles.noteThumbnail} /> : null}
        </Pressable>
      </Animated.View>
    </View>
  );
}

function NotesApp() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [title, setTitle] = useState('');
  const [blocks, setBlocks] = useState<NoteBlock[]>([createTextBlock()]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editorMode, setEditorMode] = useState<EditorMode>(null);
  const [editorMounted, setEditorMounted] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<CameraType>('back');
  const [selectedPhotoUri, setSelectedPhotoUri] = useState<string | null>(null);
  const [photoViewerZoomed, setPhotoViewerZoomed] = useState(false);
  const insets = useSafeAreaInsets();
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const photoViewerScrollRef = useRef<ScrollView>(null);
  const editorTranslateX = useRef(new Animated.Value(windowWidth)).current;
  const editorBackdropOpacity = useRef(new Animated.Value(0)).current;
  const photoViewerTranslateY = useRef(new Animated.Value(0)).current;
  const lastPhotoViewerTapAt = useRef(0);
  const textInputRefs = useRef<Record<string, TextInput | null>>({});

  const sortedNotes = useMemo(
    () =>
      [...notes].sort(
        (first, second) =>
          new Date(second.updatedAt).getTime() - new Date(first.updatedAt).getTime(),
      ),
    [notes],
  );

  const editingNote = editingId ? notes.find((note) => note.id === editingId) : undefined;
  const canSave = Boolean(
    title.trim() ||
      blocks.some((block) => block.type === 'photo' || block.text.trim()),
  );

  useEffect(() => {
    const loadNotes = async () => {
      try {
        const storedNotes = await AsyncStorage.getItem(STORAGE_KEY);
        const notesToLoad = storedNotes ?? (await AsyncStorage.getItem(LEGACY_STORAGE_KEY));

        if (notesToLoad) {
          const parsedNotes = JSON.parse(notesToLoad);

          setNotes(parsedNotes);

          if (!storedNotes) {
            await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(parsedNotes));
          }
        }
      } catch {
        setNotice('Kayıtlı notlar okunamadı.');
      } finally {
        setLoaded(true);
      }
    };

    loadNotes();
  }, []);

  useEffect(() => {
    if (!loaded) {
      return;
    }

    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(notes)).catch(() => {
      setNotice('Notlar telefona kaydedilemedi.');
    });
  }, [loaded, notes]);

  const deletePhotoFile = async (uri?: string) => {
    if (!uri) {
      return;
    }

    try {
      const photoFile = new File(uri);

      if (photoFile.exists) {
        photoFile.delete();
      }
    } catch {}
  };

  const getPhotoUrisFromBlocks = (noteBlocks: NoteBlock[]) =>
    noteBlocks
      .filter((block): block is PhotoBlock => block.type === 'photo')
      .map((block) => block.uri);

  const getPhotoUrisFromNote = (note?: Note) => {
    if (!note) {
      return [];
    }

    const uris = getPhotoUrisFromBlocks(getNoteBlocks(note));

    if (note.photoUri && !uris.includes(note.photoUri)) {
      uris.push(note.photoUri);
    }

    return uris;
  };

  const getPhotoExtension = (uri: string, fileName?: string | null) => {
    const candidate = fileName ?? uri.split('?')[0].split('/').pop();
    const extension = candidate?.match(/\.([a-zA-Z0-9]+)$/)?.[1]?.toLowerCase();

    if (!extension) {
      return 'jpg';
    }

    return extension === 'jpeg' ? 'jpg' : extension;
  };

  const copyPhotoToDocuments = (sourceUri: string, fileName?: string | null) => {
    const extension = getPhotoExtension(sourceUri, fileName);
    const sourceFile = new File(sourceUri);
    const savedFile = new File(Paths.document, `note-photo-${Date.now()}.${extension}`);

    sourceFile.copy(savedFile);

    return savedFile.uri;
  };

  const normalizeBlocksForSave = () =>
    blocks
      .filter((block) => block.type === 'photo' || block.text.trim())
      .map((block) =>
        block.type === 'text'
          ? {
              ...block,
              text: block.text.trim(),
            }
          : block,
      );

  const appendPhotoBlock = (photoUri: string) => {
    const textBlockAfterPhoto = createTextBlock();

    setBlocks((currentBlocks) => {
      let nextBlocks = [...currentBlocks];
      const lastBlock = nextBlocks[nextBlocks.length - 1];

      if (lastBlock?.type === 'text' && !lastBlock.text.trim()) {
        nextBlocks = nextBlocks.slice(0, -1);
      }

      return [...nextBlocks, createPhotoBlock(photoUri), textBlockAfterPhoto];
    });

    setTimeout(() => {
      textInputRefs.current[textBlockAfterPhoto.id]?.focus();
    }, 300);
  };

  const clearEditor = () => {
    setEditorMounted(false);
    setEditingId(null);
    setEditorMode(null);
    setTitle('');
    setBlocks([createTextBlock()]);
  };

  const animateEditorIn = () => {
    editorTranslateX.setValue(windowWidth);
    editorBackdropOpacity.setValue(0);
    setEditorMounted(true);

    Animated.parallel([
      Animated.spring(editorTranslateX, {
        damping: 24,
        stiffness: 220,
        toValue: 0,
        useNativeDriver: true,
      }),
      Animated.timing(editorBackdropOpacity, {
        duration: 220,
        toValue: 1,
        useNativeDriver: true,
      }),
    ]).start();
  };

  const closeEditorWithAnimation = (afterClose?: () => void) => {
    Keyboard.dismiss();

    Animated.parallel([
      Animated.timing(editorTranslateX, {
        duration: 220,
        toValue: windowWidth,
        useNativeDriver: true,
      }),
      Animated.timing(editorBackdropOpacity, {
        duration: 180,
        toValue: 0,
        useNativeDriver: true,
      }),
    ]).start(() => {
      clearEditor();
      afterClose?.();
    });
  };

  const startNewNote = () => {
    Keyboard.dismiss();
    setEditingId(null);
    setEditorMode('new');
    setTitle('');
    setBlocks([createTextBlock()]);
    setNotice('');
    animateEditorIn();
  };

  const editNote = (note: Note) => {
    Keyboard.dismiss();
    setEditingId(note.id);
    setEditorMode('edit');
    setTitle(note.title);
    setBlocks(ensureEditableBlocks(getNoteBlocks(note)));
    setNotice('');
    animateEditorIn();
  };

  const cancelEditor = async () => {
    Keyboard.dismiss();

    const originalPhotoUris = getPhotoUrisFromNote(editingNote);
    const currentPhotoUris = getPhotoUrisFromBlocks(blocks);

    for (const uri of currentPhotoUris) {
      if (!originalPhotoUris.includes(uri)) {
        await deletePhotoFile(uri);
      }
    }

    closeEditorWithAnimation();
  };

  const saveNote = async () => {
    const trimmedTitle = title.trim();
    const savedBlocks = normalizeBlocksForSave();

    if (!trimmedTitle && savedBlocks.length === 0) {
      return;
    }

    Keyboard.dismiss();

    const now = new Date().toISOString();

    if (editorMode === 'edit' && editingId) {
      const oldPhotoUris = getPhotoUrisFromNote(editingNote);
      const nextPhotoUris = getPhotoUrisFromBlocks(savedBlocks);

      setNotes((currentNotes) =>
        currentNotes.map((note) =>
          note.id === editingId
            ? {
                ...note,
                title: trimmedTitle,
                body: savedBlocks
                  .filter((block): block is TextBlock => block.type === 'text')
                  .map((block) => block.text)
                  .join('\n'),
                bodyAfterPhoto: undefined,
                photoUri: nextPhotoUris[0],
                blocks: savedBlocks,
                updatedAt: now,
              }
            : note,
        ),
      );

      for (const uri of oldPhotoUris) {
        if (!nextPhotoUris.includes(uri)) {
          await deletePhotoFile(uri);
        }
      }

      setNotice('Not güncellendi.');
      closeEditorWithAnimation();
      return;
    }

    const note: Note = {
      id: `${Date.now()}`,
      title: trimmedTitle,
      body: savedBlocks
        .filter((block): block is TextBlock => block.type === 'text')
        .map((block) => block.text)
        .join('\n'),
      bodyAfterPhoto: undefined,
      photoUri: getPhotoUrisFromBlocks(savedBlocks)[0],
      blocks: savedBlocks,
      createdAt: now,
      updatedAt: now,
    };

    setNotes((currentNotes) => [note, ...currentNotes]);
    setNotice('Not kaydedildi.');
    closeEditorWithAnimation();
  };

  const deleteNote = async (id: string) => {
    const noteToDelete = notes.find((note) => note.id === id);

    setNotes((currentNotes) => currentNotes.filter((note) => note.id !== id));

    if (editingId === id) {
      clearEditor();
    }

    for (const uri of getPhotoUrisFromNote(noteToDelete)) {
      await deletePhotoFile(uri);
    }
  };

  const openCamera = async () => {
    Keyboard.dismiss();

    if (permission?.granted) {
      setCameraOpen(true);
      return;
    }

    const nextPermission = await requestPermission();

    if (nextPermission.granted) {
      setCameraOpen(true);
    } else {
      setNotice('Kamera izni verilmedi.');
    }
  };

  const takePhoto = async () => {
    const picture = await cameraRef.current?.takePictureAsync({
      quality: 0.75,
      skipProcessing: false,
    });

    if (!picture?.uri) {
      return;
    }

    const savedPhotoUri = copyPhotoToDocuments(picture.uri, 'camera.jpg');

    setCameraOpen(false);
    appendPhotoBlock(savedPhotoUri);
  };

  const pickPhoto = async () => {
    Keyboard.dismiss();

    const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!permissionResult.granted) {
      setNotice('Fotoğraf arşivi izni verilmedi.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      allowsEditing: false,
      mediaTypes: ['images'],
      quality: 0.85,
    });

    if (result.canceled || !result.assets[0]?.uri) {
      return;
    }

    const asset = result.assets[0];
    const savedPhotoUri = copyPhotoToDocuments(asset.uri, asset.fileName);

    appendPhotoBlock(savedPhotoUri);
  };

  const updateTextBlock = (id: string, text: string) => {
    setBlocks((currentBlocks) =>
      currentBlocks.map((block) => (block.id === id && block.type === 'text' ? { ...block, text } : block)),
    );
  };

  const removePhotoBlock = async (id: string) => {
    const photoBlock = blocks.find((block) => block.id === id && block.type === 'photo');

    if (photoBlock?.type === 'photo' && !getPhotoUrisFromNote(editingNote).includes(photoBlock.uri)) {
      await deletePhotoFile(photoBlock.uri);
    }

    setBlocks((currentBlocks) => {
      const index = currentBlocks.findIndex((block) => block.id === id);

      if (index === -1) {
        return currentBlocks;
      }

      const nextBlocks = currentBlocks.filter((block) => block.id !== id);
      const previousBlock = nextBlocks[index - 1];
      const nextBlock = nextBlocks[index];

      if (previousBlock?.type === 'text' && nextBlock?.type === 'text') {
        const mergedText = [previousBlock.text.trimEnd(), nextBlock.text.trim()]
          .filter(Boolean)
          .join('\n');

        return [
          ...nextBlocks.slice(0, index - 1),
          { ...previousBlock, text: mergedText },
          ...nextBlocks.slice(index + 1),
        ];
      }

      return nextBlocks.length ? nextBlocks : [createTextBlock()];
    });
  };

  const confirmRemovePhotoBlock = (id: string) => {
    Alert.alert('Fotoğraf', 'Bu fotoğrafı nottan silmek istiyor musun?', [
      {
        text: 'İptal',
        style: 'cancel',
      },
      {
        text: 'Sil',
        onPress: () => {
          void removePhotoBlock(id);
        },
        style: 'destructive',
      },
    ]);
  };

  const toggleCameraFacing = () => {
    setCameraFacing((currentFacing) => (currentFacing === 'back' ? 'front' : 'back'));
  };

  const closePhotoViewer = () => {
    photoViewerTranslateY.setValue(0);
    setSelectedPhotoUri(null);
    setPhotoViewerZoomed(false);
    lastPhotoViewerTapAt.current = 0;
  };

  const openPhotoViewer = (uri: string) => {
    photoViewerTranslateY.setValue(0);
    setPhotoViewerZoomed(false);
    lastPhotoViewerTapAt.current = 0;
    setSelectedPhotoUri(uri);
  };

  const resetPhotoViewerPosition = () => {
    Animated.spring(photoViewerTranslateY, {
      damping: 18,
      stiffness: 180,
      toValue: 0,
      useNativeDriver: true,
    }).start();
  };

  const dismissPhotoViewerWithSwipe = () => {
    Animated.timing(photoViewerTranslateY, {
      duration: 180,
      toValue: windowHeight,
      useNativeDriver: true,
    }).start(closePhotoViewer);
  };

  const togglePhotoViewerZoom = (event: GestureResponderEvent) => {
    const nextZoomed = !photoViewerZoomed;
    const viewerHeight = Math.max(1, windowHeight);
    const zoomScale = 2.4;

    if (Platform.OS === 'ios') {
      if (nextZoomed) {
        const targetWidth = windowWidth / zoomScale;
        const targetHeight = viewerHeight / zoomScale;

        photoViewerScrollRef.current?.scrollResponderZoomTo({
          animated: true,
          height: targetHeight,
          width: targetWidth,
          x: Math.max(0, event.nativeEvent.locationX - targetWidth / 2),
          y: Math.max(0, event.nativeEvent.locationY - targetHeight / 2),
        });
      } else {
        photoViewerScrollRef.current?.scrollResponderZoomTo({
          animated: true,
          height: viewerHeight,
          width: windowWidth,
          x: 0,
          y: 0,
        });
      }
    }

    setPhotoViewerZoomed(nextZoomed);
  };

  const handlePhotoViewerPress = (event: GestureResponderEvent) => {
    const now = Date.now();

    if (now - lastPhotoViewerTapAt.current < 280) {
      lastPhotoViewerTapAt.current = 0;
      togglePhotoViewerZoom(event);
      return;
    }

    lastPhotoViewerTapAt.current = now;
  };

  const editorPanResponder = PanResponder.create({
    onMoveShouldSetPanResponder: (event, gesture) =>
      !selectedPhotoUri &&
      event.nativeEvent.pageX < 32 &&
      gesture.dx > 12 &&
      Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.2,
    onPanResponderGrant: () => {
      Keyboard.dismiss();
    },
    onPanResponderMove: (_, gesture) => {
      editorTranslateX.setValue(Math.max(0, gesture.dx));
      editorBackdropOpacity.setValue(Math.max(0, 1 - gesture.dx / Math.max(windowWidth, 1)));
    },
    onPanResponderRelease: (_, gesture) => {
      if (gesture.dx > windowWidth * 0.32 || gesture.vx > 0.9) {
        void cancelEditor();
        return;
      }

      Animated.parallel([
        Animated.spring(editorTranslateX, {
          damping: 24,
          stiffness: 220,
          toValue: 0,
          useNativeDriver: true,
        }),
        Animated.timing(editorBackdropOpacity, {
          duration: 160,
          toValue: 1,
          useNativeDriver: true,
        }),
      ]).start();
    },
    onPanResponderTerminate: () => {
      Animated.parallel([
        Animated.spring(editorTranslateX, {
          damping: 24,
          stiffness: 220,
          toValue: 0,
          useNativeDriver: true,
        }),
        Animated.timing(editorBackdropOpacity, {
          duration: 160,
          toValue: 1,
          useNativeDriver: true,
        }),
      ]).start();
    },
  });

  const photoViewerPanResponder = PanResponder.create({
    onMoveShouldSetPanResponder: (event, gesture) =>
      event.nativeEvent.touches.length === 1 &&
      gesture.dy > 16 &&
      Math.abs(gesture.dy) > Math.abs(gesture.dx) * 1.15,
    onPanResponderGrant: () => {
      lastPhotoViewerTapAt.current = 0;
    },
    onPanResponderMove: (_, gesture) => {
      photoViewerTranslateY.setValue(Math.max(0, gesture.dy));
    },
    onPanResponderRelease: (_, gesture) => {
      if (gesture.dy > 120 || gesture.vy > 1.1) {
        dismissPhotoViewerWithSwipe();
        return;
      }

      resetPhotoViewerPosition();
    },
    onPanResponderTerminate: resetPhotoViewerPosition,
  });

  const formatDate = (value: string) =>
    new Date(value).toLocaleDateString('tr-TR', {
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      month: 'short',
    });

  const photoViewer = (
    <Modal
      animationType="fade"
      onRequestClose={closePhotoViewer}
      visible={Boolean(selectedPhotoUri)}
    >
      <View style={styles.photoViewerScreen}>
        <StatusBar style="light" />
        <Animated.View
          style={[styles.photoViewerDragLayer, { transform: [{ translateY: photoViewerTranslateY }] }]}
          {...photoViewerPanResponder.panHandlers}
        >
          <View style={[styles.photoViewerTopBar, { paddingTop: Math.max(insets.top + 16, 36) }]}>
            <Pressable
              accessibilityLabel="Fotoğrafı kapat"
              accessibilityRole="button"
              onPress={closePhotoViewer}
              style={styles.photoViewerCloseButton}
            >
              <Ionicons color="#FFFFFF" name="close" size={26} />
            </Pressable>
          </View>

          <ScrollView
            ref={photoViewerScrollRef}
            bouncesZoom
            centerContent
            contentContainerStyle={styles.photoViewerContent}
            maximumZoomScale={4}
            minimumZoomScale={1}
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}
            style={styles.photoViewerZoomScroll}
          >
            {selectedPhotoUri ? (
              <Pressable
                accessibilityLabel="Fotoğrafı yakınlaştır"
                onPress={handlePhotoViewerPress}
                style={[
                  styles.photoViewerImageFrame,
                  {
                    height: Math.max(1, windowHeight),
                    width: windowWidth,
                  },
                ]}
              >
                <Image
                  resizeMode="contain"
                  source={{ uri: selectedPhotoUri }}
                  style={[
                    styles.photoViewerImage,
                    Platform.OS !== 'ios' &&
                      photoViewerZoomed && {
                        transform: [{ scale: 2 }],
                      },
                  ]}
                />
              </Pressable>
            ) : null}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );

  if (cameraOpen) {
    return (
      <SafeAreaView style={styles.cameraScreen}>
        <StatusBar style="light" />
        <View style={styles.cameraFrame}>
          <CameraView ref={cameraRef} active={cameraOpen} facing={cameraFacing} style={styles.camera} />
          <View style={styles.cameraTopBar}>
            <Pressable onPress={() => setCameraOpen(false)} style={styles.cameraCloseButton}>
              <Text style={styles.cameraCloseText}>Kapat</Text>
            </Pressable>
          </View>

          <View style={styles.cameraBottomBar}>
            <Pressable onPress={toggleCameraFacing} style={styles.cameraActionButton}>
              <Text style={styles.cameraActionText}>Çevir</Text>
            </Pressable>
            <Pressable onPress={takePhoto} style={styles.shutterButton}>
              <View style={styles.shutterInner} />
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  const editorScreen =
    editorMounted && editorMode ? (
      <>
        <Animated.View
          pointerEvents="none"
          style={[styles.editorBackdrop, { opacity: editorBackdropOpacity }]}
        />
        <Animated.View
          style={[styles.editorOverlay, { transform: [{ translateX: editorTranslateX }] }]}
          {...editorPanResponder.panHandlers}
        >
          <SafeAreaView style={styles.editorScreen}>
            <StatusBar style="dark" />
            <KeyboardAvoidingView
              behavior={Platform.OS === 'ios' ? 'padding' : undefined}
              style={styles.screen}
            >
              <View style={styles.editorTopBar}>
                <Pressable onPress={cancelEditor} style={styles.topBarButton}>
                  <Text style={styles.topBarButtonText}>İptal</Text>
                </Pressable>
                <Text style={styles.editorScreenTitle}>
                  {editorMode === 'edit' ? 'Notu düzenle' : 'Yeni not'}
                </Text>
                <Pressable
                  disabled={!canSave}
                  onPress={saveNote}
                  style={[styles.topBarButton, !canSave && styles.topBarButtonDisabled]}
                >
                  <Text style={[styles.topBarButtonText, !canSave && styles.topBarButtonTextDisabled]}>
                    {editorMode === 'edit' ? 'Güncelle' : 'Kaydet'}
                  </Text>
                </Pressable>
              </View>

              <ScrollView
                contentContainerStyle={styles.editorContent}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                <TextInput
                  autoFocus={editorMode === 'new'}
                  blurOnSubmit={false}
                  onChangeText={setTitle}
                  onSubmitEditing={() => {
                    const firstTextBlock = blocks.find((block): block is TextBlock => block.type === 'text');
                    if (firstTextBlock) {
                      textInputRefs.current[firstTextBlock.id]?.focus();
                    }
                  }}
                  placeholder="Başlık"
                  placeholderTextColor="#9AA4B2"
                  returnKeyType="next"
                  style={styles.noteTitleInput}
                  value={title}
                />

                {blocks.map((block, index) => {
                  if (block.type === 'photo') {
                    return (
                      <Pressable
                        key={block.id}
                        accessibilityLabel="Fotoğrafı aç"
                        onLongPress={() => confirmRemovePhotoBlock(block.id)}
                        onPress={() => {
                          Keyboard.dismiss();
                          openPhotoViewer(block.uri);
                        }}
                        style={styles.photoPreviewWrap}
                      >
                        <Image source={{ uri: block.uri }} style={styles.photoPreview} />
                      </Pressable>
                    );
                  }

                  const hasPhotoBefore = blocks.slice(0, index).some((item) => item.type === 'photo');
                  const hasPhotoAfter = blocks.slice(index + 1).some((item) => item.type === 'photo');
                  const isOnlyBlock = blocks.length === 1;

                  return (
                    <TextInput
                      key={block.id}
                      ref={(input) => {
                        textInputRefs.current[block.id] = input;
                      }}
                      multiline
                      onChangeText={(text) => updateTextBlock(block.id, text)}
                      placeholder={hasPhotoBefore ? '' : 'Notunu yaz'}
                      placeholderTextColor="#9AA4B2"
                      scrollEnabled={false}
                      style={[
                        styles.noteBodyInput,
                        !isOnlyBlock && styles.noteBodyInputCompact,
                        hasPhotoAfter && styles.noteBodyInputBeforePhoto,
                      ]}
                      textAlignVertical="top"
                      value={block.text}
                    />
                  );
                })}
              </ScrollView>

              <View style={styles.editorBottomBar}>
                <Pressable accessibilityLabel="Fotoğraf çek" onPress={openCamera} style={styles.iconButton}>
                  <Ionicons color="#223044" name="camera-outline" size={25} />
                </Pressable>
                <Pressable accessibilityLabel="Fotoğraf seç" onPress={pickPhoto} style={styles.iconButton}>
                  <Ionicons color="#223044" name="images-outline" size={25} />
                </Pressable>
              </View>
            </KeyboardAvoidingView>
            {photoViewer}
          </SafeAreaView>
        </Animated.View>
      </>
    ) : null;

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <FlatList
        contentContainerStyle={styles.listContent}
        data={sortedNotes}
        keyExtractor={(item) => item.id}
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>Henüz not yok.</Text>
            <Text style={styles.emptyText}>Yeni not butonuna basıp ilk notunu yaz.</Text>
          </View>
        }
        ListHeaderComponent={
          <View>
            <View style={styles.header}>
              <Text style={styles.title}>Notlarım</Text>
              <Text style={styles.summaryValue}>{notes.length} Not</Text>
            </View>

            {notice ? <Text style={styles.notice}>{notice}</Text> : null}
            <Text style={styles.sectionTitle}>Kayıtlı notlar</Text>
          </View>
        }
        renderItem={({ item }) => {
          const itemBlocks = getNoteBlocks(item);
          const notePreview = getDisplayTitleAndPreview(item).preview;
          const firstPhotoUri = itemBlocks.find((block): block is PhotoBlock => block.type === 'photo')?.uri;

          return (
            <NoteListItem
              date={formatDate(item.updatedAt)}
              firstPhotoUri={firstPhotoUri}
              note={item}
              onDelete={deleteNote}
              onEdit={editNote}
              preview={notePreview}
            />
          );
        }}
        showsVerticalScrollIndicator={false}
      />
      <Pressable
        accessibilityLabel="Yeni not oluştur"
        accessibilityRole="button"
        onPress={startNewNote}
        style={({ pressed }) => [
          styles.floatingNewNoteButton,
          pressed && styles.floatingNewNoteButtonPressed,
        ]}
      >
        <Ionicons color="#FFFFFF" name="create-outline" size={27} style={styles.floatingNewNoteIcon} />
      </Pressable>
      {editorScreen}
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <NotesApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#F4F6F8',
  },
  screen: {
    flex: 1,
  },
  listContent: {
    paddingBottom: 104,
    paddingHorizontal: 20,
    paddingTop: 18,
  },
  header: {
    marginBottom: 18,
  },
  eyebrow: {
    color: '#1B998B',
    fontSize: 13,
    fontWeight: '800',
    marginBottom: 8,
    textTransform: 'uppercase',
  },
  title: {
    color: '#111827',
    fontSize: 34,
    fontWeight: '800',
    lineHeight: 40,
  },
  subtitle: {
    color: '#5C6675',
    fontSize: 16,
    lineHeight: 23,
    marginTop: 10,
  },
  summary: {
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderColor: '#E1E6EF',
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 14,
    marginBottom: 14,
    padding: 16,
  },
  summaryLabel: {
    color: '#697386',
    fontSize: 13,
    fontWeight: '700',
  },
  summaryValue: {
    color: '#102A43',
    fontSize: 14,
    fontWeight: '400',
    marginTop: 2,
  },
  summaryDivider: {
    backgroundColor: '#DCE3EA',
    height: 40,
    width: 1,
  },
  summaryText: {
    color: '#5C6675',
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
  },
  floatingNewNoteButton: {
    alignItems: 'center',
    backgroundColor: '#315CFF',
    borderRadius: 30,
    bottom: 24,
    elevation: 8,
    height: 60,
    justifyContent: 'center',
    position: 'absolute',
    right: 20,
    shadowColor: '#0F172A',
    shadowOffset: {
      height: 6,
      width: 0,
    },
    shadowOpacity: 0.22,
    shadowRadius: 10,
    width: 60,
  },
  floatingNewNoteButtonPressed: {
    opacity: 0.86,
  },
  floatingNewNoteIcon: {
    transform: [{ translateX: 1 }],
  },
  notice: {
    color: '#1B5E55',
    fontSize: 13,
    fontWeight: '800',
    marginBottom: 10,
  },
  sectionTitle: {
    color: '#111827',
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 10,
    marginTop: 4,
  },
  emptyState: {
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderColor: '#E1E6EF',
    borderRadius: 8,
    borderWidth: 1,
    padding: 24,
  },
  emptyTitle: {
    color: '#172033',
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 6,
  },
  emptyText: {
    color: '#6B7280',
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  swipeRow: {
    marginBottom: 8,
    minHeight: 76,
  },
  swipeActions: {
    bottom: 0,
    flexDirection: 'row',
    gap: 6,
    left: 0,
    position: 'absolute',
    top: 0,
    width: SWIPE_ACTION_WIDTH,
  },
  swipeActionButton: {
    alignItems: 'center',
    borderRadius: 8,
    flex: 1,
    justifyContent: 'center',
  },
  swipeEditButton: {
    backgroundColor: '#315CFF',
  },
  swipeDeleteButton: {
    backgroundColor: '#DC2626',
  },
  swipeForeground: {
    backgroundColor: '#F4F6F8',
    borderRadius: 8,
  },
  noteCard: {
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderColor: '#E1E6EF',
    borderRadius: 8,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 10,
    minHeight: 76,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  noteContent: {
    flex: 1,
    minWidth: 0,
  },
  noteThumbnail: {
    backgroundColor: '#E5E7EB',
    borderRadius: 8,
    height: 54,
    width: 54,
  },
  noteMeta: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
    marginTop: 2,
  },
  noteTitle: {
    color: '#172033',
    fontSize: 15,
    fontWeight: '800',
  },
  noteDate: {
    color: '#6B7280',
    fontSize: 11,
    fontWeight: '700',
  },
  noteMetaSeparator: {
    color: '#9AA4B2',
    fontSize: 11,
    fontWeight: '800',
  },
  noteBodyCompact: {
    color: '#4B5563',
    flex: 1,
    fontSize: 12,
  },
  editorBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#0F172A',
  },
  editorOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#FFFFFF',
    shadowColor: '#0F172A',
    shadowOffset: {
      height: 0,
      width: -8,
    },
    shadowOpacity: 0.16,
    shadowRadius: 18,
    zIndex: 10,
  },
  editorScreen: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  editorTopBar: {
    alignItems: 'center',
    borderBottomColor: '#E5E7EB',
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: 54,
    paddingHorizontal: 14,
  },
  topBarButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 72,
  },
  topBarButtonDisabled: {
    opacity: 0.45,
  },
  topBarButtonText: {
    color: '#315CFF',
    fontSize: 16,
    fontWeight: '800',
  },
  topBarButtonTextDisabled: {
    color: '#7C8797',
  },
  editorScreenTitle: {
    color: '#111827',
    fontSize: 16,
    fontWeight: '800',
  },
  editorContent: {
    paddingBottom: 104,
    paddingHorizontal: 20,
    paddingTop: 18,
  },
  noteTitleInput: {
    color: '#111827',
    fontSize: 28,
    fontWeight: '800',
    lineHeight: 34,
    minHeight: 48,
    paddingVertical: 6,
  },
  noteBodyInput: {
    color: '#1F2937',
    fontSize: 17,
    lineHeight: 25,
    minHeight: 260,
    paddingTop: 8,
  },
  noteBodyInputCompact: {
    minHeight: 120,
  },
  noteBodyInputBeforePhoto: {
    minHeight: 52,
  },
  noteBodyInputAfterPhoto: {
    color: '#1F2937',
    fontSize: 17,
    lineHeight: 25,
    minHeight: 120,
    paddingTop: 8,
  },
  photoPreviewWrap: {
    marginBottom: 8,
    marginTop: 6,
  },
  photoPreview: {
    backgroundColor: '#E5E7EB',
    borderRadius: 8,
    height: 220,
    width: '100%',
  },
  removePhotoButton: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFF2ED',
    borderRadius: 8,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  removePhotoText: {
    color: '#C2410C',
    fontSize: 13,
    fontWeight: '800',
  },
  editorBottomBar: {
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderTopColor: '#E5E7EB',
    borderTopWidth: 1,
    flexDirection: 'row',
    gap: 8,
    minHeight: 58,
    paddingHorizontal: 14,
  },
  iconButton: {
    alignItems: 'center',
    backgroundColor: '#E8EDF3',
    borderRadius: 8,
    height: 42,
    justifyContent: 'center',
    width: 46,
  },
  photoViewerScreen: {
    flex: 1,
    backgroundColor: '#000000',
  },
  photoViewerDragLayer: {
    flex: 1,
  },
  photoViewerTopBar: {
    alignItems: 'flex-end',
    left: 0,
    paddingHorizontal: 16,
    paddingTop: 8,
    position: 'absolute',
    right: 0,
    top: 0,
    zIndex: 2,
  },
  photoViewerCloseButton: {
    alignItems: 'center',
    backgroundColor: 'rgba(17, 24, 39, 0.72)',
    borderRadius: 22,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  photoViewerZoomScroll: {
    flex: 1,
  },
  photoViewerContent: {
    alignItems: 'center',
    flexGrow: 1,
    justifyContent: 'center',
  },
  photoViewerImageFrame: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoViewerImage: {
    backgroundColor: '#000000',
    height: '100%',
    width: '100%',
  },
  cameraScreen: {
    flex: 1,
    backgroundColor: '#000000',
  },
  cameraFrame: {
    flex: 1,
  },
  camera: {
    ...StyleSheet.absoluteFillObject,
  },
  cameraTopBar: {
    alignItems: 'flex-end',
    left: 0,
    paddingHorizontal: 20,
    paddingTop: 18,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  cameraCloseButton: {
    backgroundColor: 'rgba(0, 0, 0, 0.62)',
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  cameraCloseText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  cameraBottomBar: {
    alignItems: 'center',
    bottom: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    left: 0,
    paddingBottom: 34,
    paddingHorizontal: 20,
    position: 'absolute',
    right: 0,
  },
  cameraActionButton: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderRadius: 8,
    left: 20,
    minWidth: 86,
    paddingHorizontal: 14,
    paddingVertical: 11,
    position: 'absolute',
  },
  cameraActionText: {
    color: '#111827',
    fontSize: 14,
    fontWeight: '800',
  },
  shutterButton: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.32)',
    borderColor: '#FFFFFF',
    borderRadius: 40,
    borderWidth: 3,
    height: 76,
    justifyContent: 'center',
    width: 76,
  },
  shutterInner: {
    backgroundColor: '#FFFFFF',
    borderRadius: 28,
    height: 56,
    width: 56,
  },
});
